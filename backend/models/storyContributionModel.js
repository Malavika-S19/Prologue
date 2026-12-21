"use strict";

const {
    transaction,
    lockUser,
    checkIds,
    fail
} = require("./storyBookmarkModel");

const {
    validateContribution
} = require("../validators/storyPublicationValidator");

async function submitContribution(
    userId, publicationId, input
) {
    checkIds(userId, publicationId);

    const contribution = validateContribution(input);

    if (!contribution) {
        fail("INVALID_CONTRIBUTION_INPUT");
    }

    return transaction(async connection => {
        await lockUser(connection, userId);

        const [rows] = await connection.execute(`
            SELECT
                CAST(p.story_id AS CHAR) AS storyId,
                CAST(s.user_id AS CHAR) AS ownerId,
                d.story_type AS storyType,
                d.allow_contributions AS allowContributions,
                c.is_ending AS isEnding
            FROM story_publications p
            JOIN ai_stories s
              ON s.id = p.story_id
            JOIN users u
              ON u.id = s.user_id
            JOIN story_publication_details d
              ON d.publication_id = p.id
            JOIN story_publication_chapters c
              ON c.publication_id = p.id
            WHERE p.id = ?
              AND c.id = ?
              AND p.status = 'published'
              AND s.status = 'active'
              AND s.visibility = 'public'
              AND u.status = 'active'
              AND u.email_verified_at IS NOT NULL
            FOR UPDATE
        `, [
            publicationId,
            contribution.parentSnapshotId
        ]);

        if (!rows.length) {
            fail("PUBLICATION_CHAPTER_NOT_FOUND");
        }

        const story = rows[0];

        if (story.ownerId === userId) {
            fail("CONTRIBUTION_OWN_STORY");
        }

        if (
            story.storyType !== "interactive" ||
            Number(story.allowContributions) !== 1
        ) {
            fail("CONTRIBUTIONS_DISABLED");
        }

        if (Number(story.isEnding) === 1) {
            fail("CONTRIBUTION_ENDING_PARENT");
        }

        const [result] = await connection.execute(`
            INSERT INTO story_contributions (
                story_id,
                publication_id,
                contributor_id,
                parent_snapshot_id,
                contribution_type,
                title,
                content,
                status
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')
        `, [
            story.storyId,
            publicationId,
            userId,
            contribution.parentSnapshotId,
            contribution.contributionType,
            contribution.title,
            contribution.content
        ]);

        return {
            contributionId: String(result.insertId),
            storyId: story.storyId,
            publicationId,
            ...contribution,
            status: "pending"
        };
    });
}

async function withdrawContribution(
    userId, contributionId
) {
    checkIds(userId, contributionId);

    return transaction(async connection => {
        await lockUser(connection, userId);

        const [rows] = await connection.execute(`
            SELECT status
            FROM story_contributions
            WHERE id = ?
              AND contributor_id = ?
            FOR UPDATE
        `, [
            contributionId,
            userId
        ]);

        if (!rows.length) {
            fail("CONTRIBUTION_NOT_FOUND");
        }

        if (rows[0].status !== "pending") {
            fail("CONTRIBUTION_INVALID_STATE");
        }

        await connection.execute(`
            UPDATE story_contributions
            SET status = 'withdrawn'
            WHERE id = ?
              AND contributor_id = ?
        `, [
            contributionId,
            userId
        ]);

        return {
            contributionId,
            status: "withdrawn"
        };
    });
}

module.exports = {
    submitContribution,
    withdrawContribution
};
