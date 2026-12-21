"use strict";

const {
    transaction,
    lockUser,
    checkIds,
    fail
} = require("./storyBookmarkModel");

async function createReaderBranch(
    userId, publicationId, snapshotId
) {
    checkIds(userId, publicationId, snapshotId);

    return transaction(async connection => {
        await lockUser(connection, userId);

        const [sources] = await connection.execute(`
            SELECT
                CAST(p.story_id AS CHAR) AS sourceStoryId,
                CAST(s.user_id AS CHAR) AS ownerId,
                d.title,
                d.description,
                d.language,
                d.genre,
                d.mood,
                d.story_length AS storyLength,
                d.story_type AS storyType,
                d.allow_reader_branching AS allowBranching
            FROM story_publications p
            JOIN ai_stories s
              ON s.id = p.story_id
            JOIN users u
              ON u.id = s.user_id
            JOIN story_publication_details d
              ON d.publication_id = p.id
            WHERE p.id = ?
              AND p.status = 'published'
              AND s.visibility = 'public'
              AND s.status = 'active'
              AND u.status = 'active'
              AND u.email_verified_at IS NOT NULL
            FOR UPDATE
        `, [publicationId]);

        if (!sources.length) {
            fail("PUBLICATION_NOT_FOUND");
        }

        const source = sources[0];

        if (
            source.storyType !== "interactive" ||
            Number(source.allowBranching) !== 1
        ) {
            fail("READER_BRANCHING_DISABLED");
        }

        if (source.ownerId === userId) {
            fail("READER_BRANCH_OWN_STORY");
        }

        const [chapters] = await connection.execute(`
            SELECT
                CAST(id AS CHAR) AS snapshotId,
                CAST(parent_snapshot_id AS CHAR)
                    AS parentSnapshotId,
                chapter_number AS chapterNumber,
                title,
                content,
                is_ending AS isEnding
            FROM story_publication_chapters
            WHERE publication_id = ?
            ORDER BY chapter_number ASC, id ASC
            FOR UPDATE
        `, [publicationId]);

        const selected = chapters.find(
            chapter => chapter.snapshotId === snapshotId
        );

        if (!selected) {
            fail("PUBLICATION_CHAPTER_NOT_FOUND");
        }

        const [choices] = await connection.execute(`
            SELECT
                CAST(id AS CHAR) AS choiceId,
                CAST(chapter_snapshot_id AS CHAR)
                    AS chapterSnapshotId,
                CAST(next_snapshot_id AS CHAR)
                    AS nextSnapshotId,
                choice_type AS choiceType,
                choice_text AS choiceText,
                display_order AS displayOrder
            FROM story_publication_choices
            WHERE publication_id = ?
            ORDER BY display_order ASC, id ASC
            FOR UPDATE
        `, [publicationId]);

        const maxDepth = chapters.reduce(
            (maximum, chapter) => Math.max(
                maximum,
                Number(chapter.chapterNumber)
            ),
            1
        );

        const lengthLimits = {
            short: 3,
            medium: 6,
            long: 10
        };

        const maxChapters = Math.max(
            maxDepth,
            lengthLimits[source.storyLength] || 6
        );

        if (maxChapters > 50) {
            fail("PUBLICATION_INVALID_STRUCTURE");
        }

        const [story] = await connection.execute(`
            INSERT INTO ai_stories (
                user_id,
                source_story_id,
                title,
                description,
                story_type,
                language,
                story_length,
                genre,
                mood,
                visibility,
                status
            )
            VALUES (
                ?, ?, ?, ?, 'interactive',
                ?, ?, ?, ?, 'private', 'active'
            )
        `, [
            userId,
            source.sourceStoryId,
            source.title,
            source.description,
            source.language,
            source.storyLength,
            source.genre,
            source.mood
        ]);

        const storyId = String(story.insertId);

        await connection.execute(`
            INSERT INTO story_settings (
                story_id,
                customization_mode,
                narrative_perspective,
                max_chapters,
                allow_reader_branching,
                allow_contributions
            )
            VALUES (
                ?, 'quick', 'automatic',
                ?, FALSE, FALSE
            )
        `, [storyId, maxChapters]);

        const chapterMap = new Map();

        for (const chapter of chapters) {
            const parentId =
                chapter.parentSnapshotId === null
                    ? null
                    : chapterMap.get(
                        chapter.parentSnapshotId
                    );

            if (
                chapter.parentSnapshotId !== null &&
                !parentId
            ) {
                fail("PUBLICATION_INVALID_STRUCTURE");
            }

            const [result] = await connection.execute(`
                INSERT INTO story_chapters (
                    story_id,
                    parent_chapter_id,
                    chapter_number,
                    title,
                    content,
                    context_summary,
                    is_ending
                )
                VALUES (?, ?, ?, ?, ?, NULL, ?)
            `, [
                storyId,
                parentId,
                chapter.chapterNumber,
                chapter.title,
                chapter.content,
                Number(chapter.isEnding) === 1
            ]);

            chapterMap.set(
                chapter.snapshotId,
                String(result.insertId)
            );
        }

        const choiceMap = new Map();

        for (const choice of choices) {
            const chapterId = chapterMap.get(
                choice.chapterSnapshotId
            );

            const nextChapterId =
                choice.nextSnapshotId === null
                    ? null
                    : chapterMap.get(
                        choice.nextSnapshotId
                    );

            if (
                !chapterId ||
                (
                    choice.nextSnapshotId !== null &&
                    !nextChapterId
                )
            ) {
                fail("PUBLICATION_INVALID_STRUCTURE");
            }

            const [result] = await connection.execute(`
                INSERT INTO story_choices (
                    story_id,
                    chapter_id,
                    next_chapter_id,
                    choice_type,
                    choice_text,
                    display_order
                )
                VALUES (?, ?, ?, ?, ?, ?)
            `, [
                storyId,
                chapterId,
                nextChapterId,
                choice.choiceType,
                choice.choiceText,
                choice.displayOrder
            ]);

            choiceMap.set(
                choice.choiceId,
                String(result.insertId)
            );
        }

        await connection.execute(`
            INSERT INTO story_branch_origins (
                branch_story_id,
                source_story_id,
                source_publication_id,
                source_snapshot_id
            )
            VALUES (?, ?, ?, ?)
        `, [
            storyId,
            source.sourceStoryId,
            publicationId,
            snapshotId
        ]);

        return {
            storyId,
            chapterId: chapterMap.get(snapshotId),
            sourceStoryId: source.sourceStoryId,
            sourcePublicationId: publicationId,
            sourceSnapshotId: snapshotId,
            visibility: "private",
            copiedChapterCount: chapters.length,
            copiedChoiceCount: choices.length,
            chargedCredits: 0,
            choices: choices
                .filter(choice =>
                    choice.chapterSnapshotId === snapshotId
                )
                .map(choice => ({
                    choiceId: choiceMap.get(choice.choiceId),
                    choiceText: choice.choiceText,
                    nextChapterId:
                        choice.nextSnapshotId === null
                            ? null
                            : chapterMap.get(
                                choice.nextSnapshotId
                            )
                }))
        };
    });
}

module.exports = {
    createReaderBranch
};
