"use strict";

const {
    validateModeration
} = require("../validators/storyPublicationValidator");

const {
    transaction,
    checkIds,
    fail
} = require("./storyBookmarkModel");

const REQUIRED_STATES = Object.freeze({
    recommend_approval: "pending_review",
    recommend_rejection: "pending_review",
    recommend_hide: "published",
    recommend_restore: "hidden",
    approve: "pending_review",
    reject: "pending_review",
    hide: "published",
    restore: "hidden"
});

async function lockModerator(connection, actorId) {
    const [rows] = await connection.execute(`
        SELECT r.name AS role
        FROM users u
        JOIN roles r ON r.id = u.role_id
        WHERE u.id = ?
          AND u.status = 'active'
          AND u.email_verified_at IS NOT NULL
        FOR UPDATE
    `, [actorId]);

    if (
        !rows.length ||
        !["admin", "moderator"].includes(rows[0].role)
    ) {
        fail("PUBLICATION_MODERATION_FORBIDDEN");
    }

    return rows[0].role;
}

async function lockPublication(
    connection, publicationId
) {
    const [references] = await connection.execute(`
        SELECT CAST(story_id AS CHAR) AS storyId
        FROM story_publications
        WHERE id = ?
    `, [publicationId]);

    if (!references.length) {
        fail("PUBLICATION_NOT_FOUND");
    }

    const storyId = references[0].storyId;

    const [stories] = await connection.execute(`
        SELECT
            CAST(user_id AS CHAR) AS ownerId,
            status
        FROM ai_stories
        WHERE id = ?
        FOR UPDATE
    `, [storyId]);

    if (
        !stories.length ||
        stories[0].status !== "active"
    ) {
        fail("PUBLICATION_STORY_NOT_FOUND");
    }

    const [rows] = await connection.execute(`
        SELECT
            status,
            version_number AS versionNumber,
            published_at AS publishedAt
        FROM story_publications
        WHERE id = ?
          AND story_id = ?
        FOR UPDATE
    `, [publicationId, storyId]);

    if (!rows.length) {
        fail("PUBLICATION_NOT_FOUND");
    }

    return {
        storyId,
        ownerId: stories[0].ownerId,
        ...rows[0]
    };
}

async function supersedeCurrent(
    connection, storyId, publicationId
) {
    await connection.execute(`
        UPDATE story_publications
        SET status = 'superseded'
        WHERE story_id = ?
          AND status = 'published'
          AND id <> ?
    `, [storyId, publicationId]);
}

async function setVisibility(
    connection, storyId, visibility
) {
    await connection.execute(`
        UPDATE ai_stories
        SET visibility = ?
        WHERE id = ?
    `, [visibility, storyId]);
}

async function moderatePublication(
    actorId, publicationId, input
) {
    checkIds(actorId, publicationId);

    return transaction(async connection => {
        const role = await lockModerator(
            connection, actorId
        );

        const decision = validateModeration(
            input, role
        );

        if (!decision) {
            fail("INVALID_MODERATION_INPUT");
        }

        const publication = await lockPublication(
            connection, publicationId
        );

        const { storyId, ownerId } = publication;
        const { action, reason } = decision;

        if (ownerId === actorId) {
            fail("PUBLICATION_SELF_MODERATION");
        }

        if (
            publication.status !== REQUIRED_STATES[action]
        ) {
            fail("PUBLICATION_INVALID_STATE");
        }

        let status = publication.status;

        switch (action) {
            case "approve": {
                await supersedeCurrent(
                    connection,
                    storyId,
                    publicationId
                );

                await connection.execute(`
                    UPDATE story_publications
                    SET status = 'published',
                        reviewed_by = ?,
                        review_reason = ?,
                        reviewed_at = UTC_TIMESTAMP(),
                        published_at = UTC_TIMESTAMP()
                    WHERE id = ?
                `, [
                    actorId,
                    reason,
                    publicationId
                ]);

                await setVisibility(
                    connection, storyId, "public"
                );

                status = "published";
                break;
            }

            case "reject": {
                await connection.execute(`
                    UPDATE story_publications
                    SET status = 'rejected',
                        reviewed_by = ?,
                        review_reason = ?,
                        reviewed_at = UTC_TIMESTAMP()
                    WHERE id = ?
                `, [
                    actorId,
                    reason,
                    publicationId
                ]);

                status = "rejected";
                break;
            }

            case "hide": {
                await connection.execute(`
                    UPDATE story_publications
                    SET status = 'hidden'
                    WHERE id = ?
                `, [publicationId]);

                await setVisibility(
                    connection, storyId, "private"
                );

                status = "hidden";
                break;
            }

            case "restore": {
                if (!publication.publishedAt) {
                    fail("PUBLICATION_INVALID_STATE");
                }

                const [newer] = await connection.execute(`
                    SELECT id
                    FROM story_publications
                    WHERE story_id = ?
                      AND version_number > ?
                      AND published_at IS NOT NULL
                    LIMIT 1
                    FOR UPDATE
                `, [
                    storyId,
                    publication.versionNumber
                ]);

                if (newer.length) {
                    fail("PUBLICATION_NEWER_VERSION");
                }

                const [current] = await connection.execute(`
                    SELECT id
                    FROM story_publications
                    WHERE story_id = ?
                      AND status = 'published'
                    FOR UPDATE
                `, [storyId]);

                if (current.length) {
                    fail("PUBLICATION_CURRENT_EXISTS");
                }

                await connection.execute(`
                    UPDATE story_publications
                    SET status = 'published'
                    WHERE id = ?
                `, [publicationId]);

                await setVisibility(
                    connection, storyId, "public"
                );

                status = "published";
                break;
            }

            default:
                // Recommendations do not change status.
                break;
        }

        await connection.execute(`
            INSERT INTO story_moderation_logs (
                story_id,
                publication_id,
                actor_id,
                actor_role,
                action,
                reason
            )
            VALUES (?, ?, ?, ?, ?, ?)
        `, [
            storyId,
            publicationId,
            actorId,
            role,
            action,
            reason
        ]);

        return {
            publicationId,
            storyId,
            action,
            status,
            recommendationOnly:
                action.startsWith("recommend_")
        };
    });
}

module.exports = {
    moderatePublication,
    lockModerator
};
