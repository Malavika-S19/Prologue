"use strict";

const {
    validateSubmission
} = require("../validators/storyPublicationValidator");

const {
    transaction,
    lockUser,
    checkStory,
    checkIds,
    fail
} = require("./storyBookmarkModel");

const {
    createPublicationSnapshot
} = require("./storyPublicationSnapshotModel");

async function submitPublication(
    userId, storyId, input = {}
) {
    checkIds(userId, storyId);

    const permissions = validateSubmission(input);

    if (!permissions) {
        fail("INVALID_PUBLICATION_INPUT");
    }

    return transaction(async connection => {
        await lockUser(connection, userId);

        await checkStory(
            connection, userId, storyId
        );

        const [branches] = await connection.execute(`
            SELECT branch_story_id
            FROM story_branch_origins
            WHERE branch_story_id = ?
            FOR UPDATE
        `, [storyId]);

        if (branches.length) {
            fail("BRANCH_PUBLICATION_FORBIDDEN");
        }

        const [stories] = await connection.execute(`
            SELECT story_type AS storyType
            FROM ai_stories
            WHERE id = ?
            FOR UPDATE
        `, [storyId]);

        if (
            stories[0].storyType !== "interactive" &&
            (
                permissions.allowReaderBranching ||
                permissions.allowContributions
            )
        ) {
            fail("PUBLICATION_INTERACTIVE_REQUIRED");
        }

        const [pending] = await connection.execute(`
            SELECT id
            FROM story_publications
            WHERE story_id = ?
              AND status = 'pending_review'
            FOR UPDATE
        `, [storyId]);

        if (pending.length) {
            fail("PUBLICATION_ALREADY_PENDING");
        }

        const [versions] = await connection.execute(`
            SELECT COALESCE(
                MAX(version_number), 0
            ) AS latestVersion
            FROM story_publications
            WHERE story_id = ?
        `, [storyId]);

        const versionNumber =
            Number(versions[0].latestVersion) + 1;

        if (versionNumber > 4294967295) {
            fail("PUBLICATION_VERSION_LIMIT");
        }

        const [result] = await connection.execute(`
            INSERT INTO story_publications (
                story_id,
                version_number,
                status,
                submitted_by,
                submitted_at
            )
            VALUES (
                ?, ?, 'pending_review', ?,
                UTC_TIMESTAMP()
            )
        `, [
            storyId,
            versionNumber,
            userId
        ]);

        const publicationId = String(result.insertId);

        const snapshot = await createPublicationSnapshot(
            connection,
            publicationId,
            storyId,
            permissions
        );

        return {
            publicationId,
            storyId,
            versionNumber,
            status: "pending_review",
            ...permissions,
            ...snapshot
        };
    });
}

async function withdrawPublication(
    userId, storyId, publicationId
) {
    checkIds(userId, storyId, publicationId);

    return transaction(async connection => {
        await lockUser(connection, userId);

        await checkStory(
            connection, userId, storyId
        );

        const [rows] = await connection.execute(`
            SELECT status
            FROM story_publications
            WHERE id = ?
              AND story_id = ?
            FOR UPDATE
        `, [publicationId, storyId]);

        if (!rows.length) {
            fail("PUBLICATION_NOT_FOUND");
        }

        if (rows[0].status !== "pending_review") {
            fail("PUBLICATION_INVALID_STATE");
        }

        await connection.execute(`
            UPDATE story_publications
            SET status = 'withdrawn'
            WHERE id = ?
              AND story_id = ?
        `, [publicationId, storyId]);

        return {
            publicationId,
            storyId,
            status: "withdrawn"
        };
    });
}

async function unpublishStory(
    userId, storyId
) {
    checkIds(userId, storyId);

    return transaction(async connection => {
        await lockUser(connection, userId);

        await checkStory(
            connection, userId, storyId
        );

        const [rows] = await connection.execute(`
            SELECT
                CAST(id AS CHAR) AS publicationId
            FROM story_publications
            WHERE story_id = ?
              AND status = 'published'
            FOR UPDATE
        `, [storyId]);

        if (!rows.length) {
            fail("PUBLICATION_NOT_FOUND");
        }

        const publicationId = rows[0].publicationId;

        await connection.execute(`
            UPDATE story_publications
            SET status = 'unpublished'
            WHERE id = ?
              AND story_id = ?
        `, [publicationId, storyId]);

        await connection.execute(`
            UPDATE story_publications
            SET status = 'withdrawn'
            WHERE story_id = ?
              AND status = 'pending_review'
        `, [storyId]);

        await connection.execute(`
            UPDATE ai_stories
            SET visibility = 'private'
            WHERE id = ?
        `, [storyId]);

        return {
            publicationId,
            storyId,
            status: "unpublished",
            visibility: "private"
        };
    });
}

module.exports = {
    submitPublication,
    withdrawPublication,
    unpublishStory
};
