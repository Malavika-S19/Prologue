"use strict";

const {
    transaction,
    lockUser,
    checkStory,
    checkIds,
    fail
} = require("./storyBookmarkModel");

const {
    normalizeText
} = require("../validators/storyPublicationValidator");

const {
    validBody
} = require("../validators/storyReadingValidator");

async function reviewContribution(
    userId, storyId, contributionId, input
) {
    checkIds(userId, storyId, contributionId);

    if (!validBody(input, ["action", "reason"])) {
        fail("INVALID_CONTRIBUTION_INPUT");
    }

    if (!["accept", "reject"].includes(input.action)) {
        fail("INVALID_CONTRIBUTION_INPUT");
    }

    const reason = normalizeText(input.reason, 1000);

    if (!reason) {
        fail("INVALID_CONTRIBUTION_INPUT");
    }

    return transaction(async connection => {
        await lockUser(connection, userId);

        await checkStory(
            connection, userId, storyId
        );

        const [rows] = await connection.execute(`
            SELECT
                CAST(c.publication_id AS CHAR)
                    AS publicationId,
                CAST(c.parent_snapshot_id AS CHAR)
                    AS parentSnapshotId,
                CAST(c.contributor_id AS CHAR)
                    AS contributorId,
                c.contribution_type AS contributionType,
                c.title,
                c.content,
                c.status
            FROM story_contributions c
            WHERE c.id = ?
              AND c.story_id = ?
            FOR UPDATE
        `, [contributionId, storyId]);

        if (!rows.length) {
            fail("CONTRIBUTION_NOT_FOUND");
        }

        const contribution = rows[0];

        if (contribution.status !== "pending") {
            fail("CONTRIBUTION_INVALID_STATE");
        }

        if (input.action === "reject") {
            await connection.execute(`
                UPDATE story_contributions
                SET status = 'rejected',
                    reviewed_by = ?,
                    review_reason = ?,
                    reviewed_at = UTC_TIMESTAMP()
                WHERE id = ?
            `, [
                userId,
                reason,
                contributionId
            ]);

            return {
                contributionId,
                storyId,
                status: "rejected"
            };
        }

        if (contribution.contributorId === null) {
            fail("CONTRIBUTOR_UNAVAILABLE");
        }

        const [contributors] = await connection.execute(`
            SELECT id
            FROM users
            WHERE id = ?
              AND status = 'active'
              AND email_verified_at IS NOT NULL
            FOR UPDATE
        `, [contribution.contributorId]);

        if (!contributors.length) {
            fail("CONTRIBUTOR_UNAVAILABLE");
        }

        const [parents] = await connection.execute(`
            SELECT
                CAST(live.id AS CHAR) AS parentChapterId,
                live.chapter_number AS chapterNumber,
                live.is_ending AS isEnding,
                live.title AS liveTitle,
                live.content AS liveContent,
                snap.title AS snapshotTitle,
                snap.content AS snapshotContent,
                snap.chapter_number AS snapshotNumber,
                settings.max_chapters AS maxChapters
            FROM story_publications p
            JOIN story_publication_details d
              ON d.publication_id = p.id
            JOIN story_publication_chapters snap
              ON snap.publication_id = p.id
            JOIN story_chapters live
              ON live.id = snap.source_chapter_id
             AND live.story_id = p.story_id
            JOIN story_settings settings
              ON settings.story_id = p.story_id
            JOIN ai_stories s
              ON s.id = p.story_id
            WHERE p.id = ?
              AND p.story_id = ?
              AND snap.id = ?
              AND p.status = 'published'
              AND s.visibility = 'public'
              AND s.status = 'active'
              AND s.story_type = 'interactive'
              AND d.story_type = 'interactive'
              AND d.allow_contributions = TRUE
            FOR UPDATE
        `, [
            contribution.publicationId,
            storyId,
            contribution.parentSnapshotId
        ]);

        if (!parents.length) {
            fail("CONTRIBUTION_SOURCE_UNAVAILABLE");
        }

        const parent = parents[0];

        if (
            Number(parent.isEnding) === 1 ||
            parent.liveTitle !== parent.snapshotTitle ||
            parent.liveContent !== parent.snapshotContent ||
            Number(parent.chapterNumber) !==
                Number(parent.snapshotNumber)
        ) {
            fail("CONTRIBUTION_PARENT_CHANGED");
        }

        const chapterNumber =
            Number(parent.chapterNumber) + 1;

        const maxChapters =
            Number(parent.maxChapters);

        if (chapterNumber > maxChapters) {
            fail("CONTRIBUTION_CHAPTER_LIMIT");
        }

        const isEnding =
            contribution.contributionType ===
                "alternative_ending" ||
            chapterNumber === maxChapters;

        const [choices] = await connection.execute(`
            SELECT
                id,
                display_order AS displayOrder
            FROM story_choices
            WHERE story_id = ?
              AND chapter_id = ?
            FOR UPDATE
        `, [
            storyId,
            parent.parentChapterId
        ]);

        const maxOrder = choices.reduce(
            (maximum, choice) => Math.max(
                maximum,
                Number(choice.displayOrder || 0)
            ),
            0
        );

        if (maxOrder >= 65535) {
            fail("CONTRIBUTION_CHOICE_LIMIT");
        }

        const [chapter] = await connection.execute(`
            INSERT INTO story_chapters (
                story_id,
                parent_chapter_id,
                chapter_number,
                title,
                content,
                context_summary,
                is_ending
            )
            VALUES (?, ?, ?, ?, ?, ?, ?)
        `, [
            storyId,
            parent.parentChapterId,
            chapterNumber,
            contribution.title,
            contribution.content,
            null,
            isEnding
        ]);

        const mergedChapterId =
            String(chapter.insertId);

        await connection.execute(`
            INSERT INTO story_choices (
                story_id,
                chapter_id,
                next_chapter_id,
                choice_type,
                choice_text,
                display_order
            )
            VALUES (?, ?, ?, 'custom', ?, ?)
        `, [
            storyId,
            parent.parentChapterId,
            mergedChapterId,
            contribution.title,
            maxOrder + 1
        ]);

        if (!isEnding) {
            await connection.execute(`
                INSERT INTO story_choices (
                    story_id,
                    chapter_id,
                    next_chapter_id,
                    choice_type,
                    choice_text,
                    display_order
                )
                VALUES (?, ?, NULL, 'custom', ?, 1)
            `, [
                storyId,
                mergedChapterId,
                "Continue the story"
            ]);
        }

        await connection.execute(`
            UPDATE story_contributions
            SET status = 'accepted',
                reviewed_by = ?,
                review_reason = ?,
                reviewed_at = UTC_TIMESTAMP(),
                merged_chapter_id = ?
            WHERE id = ?
        `, [
            userId,
            reason,
            mergedChapterId,
            contributionId
        ]);

        await connection.execute(`
            UPDATE ai_stories
            SET updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `, [storyId]);

        return {
            contributionId,
            storyId,
            mergedChapterId,
            chapterNumber,
            isEnding,
            status: "accepted",
            requiresNewPublication: true
        };
    });
}

module.exports = {
    reviewContribution
};
