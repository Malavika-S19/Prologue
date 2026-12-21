"use strict";

const pool = require("../config/db");

const {
    transaction,
    checkIds,
    lockUser,
    fail
} = require("./storyBookmarkModel");

const {
    checkPostAccess
} = require("./literaryAccessModel");

const {
    invalid
} = require("../validators/literaryPostValidator");

const {
    validatePage
} = require("../validators/storyReadingValidator");

async function setLike(userId, postId, liked) {
    checkIds(userId, postId);

    return transaction(async connection => {
        await lockUser(connection, userId);

        if (liked) {
            await checkPostAccess(connection, userId, postId);

            await connection.execute(`
                INSERT INTO literary_likes
                    (post_id, user_id)
                VALUES (?, ?)
                ON DUPLICATE KEY UPDATE user_id = ?
            `, [postId, userId, userId]);
        } else {
            await connection.execute(`
                DELETE FROM literary_likes
                WHERE post_id = ? AND user_id = ?
            `, [postId, userId]);
        }

        return { postId, liked };
    });
}

async function setBookmark(userId, postId, bookmarked) {
    checkIds(userId, postId);

    return transaction(async connection => {
        await lockUser(connection, userId);

        if (bookmarked) {
            await checkPostAccess(connection, userId, postId);

            await connection.execute(`
                INSERT INTO literary_bookmarks
                    (user_id, post_id)
                VALUES (?, ?)
                ON DUPLICATE KEY UPDATE user_id = ?
            `, [userId, postId, userId]);
        } else {
            await connection.execute(`
                DELETE FROM literary_bookmarks
                WHERE user_id = ? AND post_id = ?
            `, [userId, postId]);
        }

        return { postId, bookmarked };
    });
}

async function getEngagement(userId, postId) {
    return transaction(async connection => {
        await lockUser(connection, userId);
        await checkPostAccess(connection, userId, postId);

        const [rows] = await connection.execute(`
            SELECT
                (
                    SELECT COUNT(*)
                    FROM literary_likes l
                    JOIN users u ON u.id = l.user_id
                    WHERE l.post_id = ?
                      AND u.status = 'active'
                      AND u.email_verified_at IS NOT NULL
                ) AS likeCount,
                (
                    SELECT COUNT(*)
                    FROM literary_comments c
                    JOIN users u ON u.id = c.user_id
                    WHERE c.post_id = ?
                      AND c.status = 'active'
                      AND u.status = 'active'
                      AND u.email_verified_at IS NOT NULL
                ) AS commentCount,
                EXISTS (
                    SELECT 1 FROM literary_likes
                    WHERE post_id = ? AND user_id = ?
                ) AS liked,
                EXISTS (
                    SELECT 1 FROM literary_bookmarks
                    WHERE post_id = ? AND user_id = ?
                ) AS bookmarked
        `, [
            postId,
            postId,
            postId, userId,
            postId, userId
        ]);

        return {
            postId,
            likeCount: Number(rows[0].likeCount),
            commentCount: Number(rows[0].commentCount),
            liked: Number(rows[0].liked) === 1,
            bookmarked: Number(rows[0].bookmarked) === 1
        };
    });
}

async function listBookmarks(userId, pageInput) {
    checkIds(userId);

    const page = validatePage(pageInput);

    if (!page) invalid();

    const [rows] = await pool.execute(`
        SELECT
            CAST(p.id AS CHAR) AS postId,
            p.section,
            p.title,
            p.content,
            p.visibility,
            u.username AS authorUsername,
            b.created_at AS bookmarkedAt
        FROM literary_bookmarks b
        JOIN literary_posts p ON p.id = b.post_id
        JOIN users u ON u.id = p.user_id
        WHERE b.user_id = ?
          AND p.status = 'published'
          AND u.status = 'active'
          AND u.email_verified_at IS NOT NULL
          AND (
              p.visibility = 'public'
              OR p.user_id = ?
              OR (
                  p.visibility = 'followers'
                  AND EXISTS (
                      SELECT 1 FROM user_follows f
                      WHERE f.follower_id = ?
                        AND f.following_id = p.user_id
                  )
              )
          )
        ORDER BY b.created_at DESC, p.id DESC
        LIMIT 21 OFFSET ?
    `, [
        userId, userId, userId,
        (page - 1) * 20
    ]);

    return {
        page,
        pageSize: 20,
        hasMore: rows.length > 20,
        posts: rows.slice(0, 20)
    };
}

function validateTags(input) {
    if (!Array.isArray(input) || input.length > 10) {
        invalid();
    }

    const tags = input.map(value => {
        if (typeof value !== "string") invalid();

        const tag = value.trim()
            .replace(/^#/, "")
            .normalize("NFC")
            .toLowerCase();

        if (
            !tag ||
            tag.length > 60 ||
            !/^[\p{L}\p{M}\p{N}_-]+$/u.test(tag)
        ) {
            invalid();
        }

        return tag;
    });

    return [...new Set(tags)].sort();
}

async function setTags(userId, postId, input) {
    checkIds(userId, postId);

    const tags = validateTags(input);

    return transaction(async connection => {
        await lockUser(connection, userId);

        const [posts] = await connection.execute(`
            SELECT id FROM literary_posts
            WHERE id = ?
              AND user_id = ?
              AND status IN ('draft','published')
            FOR UPDATE
        `, [postId, userId]);

        if (!posts.length) {
            fail("LIBRARY_STORY_NOT_FOUND");
        }

        await connection.execute(`
            DELETE FROM literary_post_tags
            WHERE post_id = ?
        `, [postId]);

        for (const tag of tags) {
            await connection.execute(`
                INSERT INTO literary_tags (name)
                VALUES (?)
                ON DUPLICATE KEY UPDATE
                    id = LAST_INSERT_ID(id)
            `, [tag]);

            await connection.execute(`
                INSERT INTO literary_post_tags
                    (post_id, tag_id)
                VALUES (?, LAST_INSERT_ID())
                ON DUPLICATE KEY UPDATE tag_id = literary_post_tags.tag_id
            `, [postId]);
        }

        return { postId, tags };
    });
}

async function getTags(userId, postId) {
    checkIds(userId, postId);

    return transaction(async connection => {
        await lockUser(connection, userId);

        const [owned] = await connection.execute(`
            SELECT id FROM literary_posts
            WHERE id = ?
              AND user_id = ?
              AND status <> 'deleted'
            FOR UPDATE
        `, [postId, userId]);

        if (!owned.length) {
            await checkPostAccess(connection, userId, postId);
        }

        const [rows] = await connection.execute(`
            SELECT t.name
            FROM literary_post_tags pt
            JOIN literary_tags t ON t.id = pt.tag_id
            WHERE pt.post_id = ?
            ORDER BY t.name
        `, [postId]);

        return {
            postId,
            tags: rows.map(row => row.name)
        };
    });
}

module.exports = {
    setLike,
    setBookmark,
    getEngagement,
    listBookmarks,
    setTags,
    getTags,
    validateTags
};
