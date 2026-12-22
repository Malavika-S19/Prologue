"use strict";

const {
    transaction,
    checkIds,
    fail
} = require("./storyBookmarkModel");

async function requireAdmin(connection, actorId) {
    checkIds(actorId);

    const [rows] = await connection.execute(`
        SELECT u.id
        FROM users u
        JOIN roles r ON r.id = u.role_id
        WHERE u.id = CAST(? AS UNSIGNED)
          AND u.status = 'active'
          AND u.email_verified_at IS NOT NULL
          AND r.name = 'admin'
        FOR UPDATE
    `, [actorId]);

    if (!rows.length) {
        fail("PUBLICATION_MODERATION_FORBIDDEN");
    }
}

async function listReviews(actorId, query = {}) {
    const status = query.status ?? "active";
    const rawPage = query.page ?? "1";

    if (
        !["active", "hidden"].includes(status) ||
        typeof rawPage !== "string" ||
        !/^[1-9][0-9]{0,3}$/.test(rawPage) ||
        Object.keys(query).some(
            key => !["status", "page"].includes(key)
        )
    ) {
        fail("INVALID_MODERATION_INPUT");
    }

    const page = Number(rawPage);

    return transaction(async connection => {
        await requireAdmin(connection, actorId);

        const [rows] = await connection.execute(`
            SELECT
                CAST(r.id AS CHAR) AS reviewId,
                CAST(r.story_id AS CHAR) AS storyId,
                CAST(r.user_id AS CHAR) AS userId,
                u.username,
                r.rating,
                r.review_text AS reviewText,
                r.contains_spoilers AS containsSpoilers,
                r.status,
                r.created_at AS createdAt
            FROM story_reviews r
            JOIN users u ON u.id = r.user_id
            WHERE r.status = ?
            ORDER BY r.created_at DESC, r.id DESC
            LIMIT 21 OFFSET ?
        `, [status, (page - 1) * 20]);

        return {
            page,
            pageSize: 20,
            hasMore: rows.length > 20,
            reviews: rows.slice(0, 20)
        };
    });
}

async function moderateReview(actorId, reviewId, input) {
    checkIds(actorId, reviewId);

    if (
        !input ||
        typeof input !== "object" ||
        Array.isArray(input) ||
        Object.keys(input).some(
            key => !["action", "reason"].includes(key)
        ) ||
        !["hide", "restore"].includes(input.action) ||
        typeof input.reason !== "string" ||
        !input.reason.trim() ||
        input.reason.trim().length > 1000
    ) {
        fail("INVALID_MODERATION_INPUT");
    }

    const reason = input.reason.trim();

    return transaction(async connection => {
        await requireAdmin(connection, actorId);

        const [rows] = await connection.execute(`
            SELECT
                CAST(user_id AS CHAR) AS ownerId,
                status
            FROM story_reviews
            WHERE id = CAST(? AS UNSIGNED)
            FOR UPDATE
        `, [reviewId]);

        if (!rows.length) {
            fail("REVIEW_NOT_FOUND");
        }

        const review = rows[0];

        if (review.ownerId === actorId) {
            fail("PUBLICATION_SELF_MODERATION");
        }

        const expectedStatus =
            input.action === "hide" ? "active" : "hidden";

        const newStatus =
            input.action === "hide" ? "hidden" : "active";

        if (review.status !== expectedStatus) {
            fail("REVIEW_INVALID_STATE");
        }

        await connection.execute(`
            UPDATE story_reviews
            SET status = ?
            WHERE id = CAST(? AS UNSIGNED)
        `, [newStatus, reviewId]);

        await connection.execute(`
            INSERT INTO story_review_moderation_logs (
                review_id,
                actor_id,
                action,
                reason
            ) VALUES (?, ?, ?, ?)
        `, [
            reviewId,
            actorId,
            input.action,
            reason
        ]);

        return {
            reviewId,
            action: input.action,
            status: newStatus
        };
    });
}

module.exports = {
    listReviews,
    moderateReview
};
