"use strict";

const { fail } = require("./storyBookmarkModel");

async function createPublicationSnapshot(
    connection,
    publicationId,
    storyId,
    permissions
) {
    const [details] = await connection.execute(`
        INSERT INTO story_publication_details (
            publication_id,
            title,
            description,
            story_type,
            language,
            story_length,
            genre,
            mood,
            allow_reader_branching,
            allow_contributions
        )
        SELECT
            ?,
            title,
            description,
            story_type,
            language,
            story_length,
            genre,
            mood,
            ?,
            ?
        FROM ai_stories
        WHERE id = ?
          AND status = 'active'
    `, [
        publicationId,
        permissions.allowReaderBranching,
        permissions.allowContributions,
        storyId
    ]);

    if (details.affectedRows !== 1) {
        fail("PUBLICATION_STORY_NOT_FOUND");
    }

    const [chapters] = await connection.execute(`
        SELECT
            CAST(id AS CHAR) AS chapterId,
            CAST(parent_chapter_id AS CHAR) AS parentId,
            chapter_number AS chapterNumber,
            title,
            content,
            is_ending AS isEnding
        FROM story_chapters
        WHERE story_id = ?
        ORDER BY chapter_number ASC, id ASC
        FOR UPDATE
    `, [storyId]);

    if (!chapters.length) {
        fail("PUBLICATION_EMPTY_STORY");
    }

    const roots = chapters.filter(
        chapter => chapter.parentId === null
    );

    if (
        roots.length !== 1 ||
        Number(roots[0].chapterNumber) !== 1
    ) {
        fail("PUBLICATION_INVALID_STRUCTURE");
    }

    const chapterMap = new Map();
    const sourceMap = new Map();

    for (const chapter of chapters) {
        sourceMap.set(chapter.chapterId, chapter);
    }

    for (const chapter of chapters) {
        let parentSnapshotId = null;

        if (chapter.parentId !== null) {
            parentSnapshotId = chapterMap.get(
                chapter.parentId
            );

            const parent = sourceMap.get(
                chapter.parentId
            );

            if (
                !parentSnapshotId ||
                !parent ||
                Number(parent.isEnding) === 1 ||
                Number(chapter.chapterNumber) !==
                    Number(parent.chapterNumber) + 1
            ) {
                fail("PUBLICATION_INVALID_STRUCTURE");
            }
        }

        const [result] = await connection.execute(`
            INSERT INTO story_publication_chapters (
                publication_id,
                source_chapter_id,
                parent_snapshot_id,
                chapter_number,
                title,
                content,
                is_ending
            )
            VALUES (?, ?, ?, ?, ?, ?, ?)
        `, [
            publicationId,
            chapter.chapterId,
            parentSnapshotId,
            chapter.chapterNumber,
            chapter.title,
            chapter.content,
            Number(chapter.isEnding) === 1
        ]);

        chapterMap.set(
            chapter.chapterId,
            String(result.insertId)
        );
    }

    const [choices] = await connection.execute(`
        SELECT
            CAST(chapter_id AS CHAR) AS chapterId,
            CAST(next_chapter_id AS CHAR) AS nextChapterId,
            choice_type AS choiceType,
            choice_text AS choiceText,
            display_order AS displayOrder
        FROM story_choices
        WHERE story_id = ?
        ORDER BY chapter_id, display_order, id
        FOR UPDATE
    `, [storyId]);

    const linkedChapters = new Set();

    for (const choice of choices) {
        const chapterSnapshotId = chapterMap.get(
            choice.chapterId
        );

        const sourceChapter = sourceMap.get(
            choice.chapterId
        );

        if (
            !chapterSnapshotId ||
            !sourceChapter ||
            Number(sourceChapter.isEnding) === 1
        ) {
            fail("PUBLICATION_INVALID_STRUCTURE");
        }

        let nextSnapshotId = null;

        if (choice.nextChapterId !== null) {
            nextSnapshotId = chapterMap.get(
                choice.nextChapterId
            );

            const target = sourceMap.get(
                choice.nextChapterId
            );

            if (
                !nextSnapshotId ||
                !target ||
                target.parentId !== choice.chapterId ||
                linkedChapters.has(choice.nextChapterId)
            ) {
                fail("PUBLICATION_INVALID_STRUCTURE");
            }

            linkedChapters.add(choice.nextChapterId);
        }

        await connection.execute(`
            INSERT INTO story_publication_choices (
                publication_id,
                chapter_snapshot_id,
                next_snapshot_id,
                choice_type,
                choice_text,
                display_order
            )
            VALUES (?, ?, ?, ?, ?, ?)
        `, [
            publicationId,
            chapterSnapshotId,
            nextSnapshotId,
            choice.choiceType,
            choice.choiceText,
            choice.displayOrder
        ]);
    }

    for (const chapter of chapters) {
        if (
            chapter.parentId !== null &&
            !linkedChapters.has(chapter.chapterId)
        ) {
            fail("PUBLICATION_INVALID_STRUCTURE");
        }
    }

    return {
        chapterCount: chapters.length,
        choiceCount: choices.length,
        rootSnapshotId: chapterMap.get(
            roots[0].chapterId
        )
    };
}

module.exports = {
    createPublicationSnapshot
};
