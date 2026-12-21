"use strict";

const {
    transaction, lockUser, checkIds, fail
} = require("./storyBookmarkModel");

const {
    invalid
} = require("../validators/literaryPostValidator");

const {
    validatePage
} = require("../validators/storyReadingValidator");

async function setFollow(userId, targetId, following) {
    checkIds(userId, targetId);

    if (userId === targetId) invalid();

    return transaction(async connection => {
        await lockUser(connection, userId);

        if (following) {
            const [rows] = await connection.execute(`
                SELECT u.id FROM users u
                JOIN profiles p ON p.user_id = u.id
                WHERE u.id = ?
                  AND u.status = 'active'
                  AND u.email_verified_at IS NOT NULL
                  AND p.is_public = TRUE
                FOR UPDATE
            `, [targetId]);

            if (!rows.length) {
                fail("LIBRARY_STORY_NOT_FOUND");
            }

            await connection.execute(`
                INSERT INTO user_follows
                    (follower_id, following_id)
                VALUES (?, ?)
                ON DUPLICATE KEY UPDATE following_id = ?
            `, [userId, targetId, targetId]);
        } else {
            await connection.execute(`
                DELETE FROM user_follows
                WHERE follower_id = ?
                  AND following_id = ?
            `, [userId, targetId]);
        }

        return { userId: targetId, following };
    });
}

async function listConnections(userId, direction, pageInput) {
    checkIds(userId);

    const page = validatePage(pageInput);
    if (!page) invalid();

    if (!["followers", "following"].includes(direction)) {
        invalid();
    }

    const followers = direction === "followers";

    const joinColumn = followers
        ? "follower_id"
        : "following_id";

    const filterColumn = followers
        ? "following_id"
        : "follower_id";

    return transaction(async connection => {
        await lockUser(connection, userId);

        const [rows] = await connection.execute(`
            SELECT
                CAST(u.id AS CHAR) AS userId,
                u.username,
                f.created_at AS followedAt
            FROM user_follows f
            JOIN users u ON u.id = f.${joinColumn}
            WHERE f.${filterColumn} = ?
              AND u.status = 'active'
              AND u.email_verified_at IS NOT NULL
            ORDER BY f.created_at DESC, u.id DESC
            LIMIT 21 OFFSET ?
        `, [userId, (page - 1) * 20]);

        return {
            page,
            pageSize: 20,
            hasMore: rows.length > 20,
            users: rows.slice(0, 20)
        };
    });
}

module.exports = {
    setFollow,
    listConnections
};
