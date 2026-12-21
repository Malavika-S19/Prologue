"use strict";

const pool = require("../config/db");

const {
    transaction,
    lockUser,
    checkIds,
    fail
} = require("./storyBookmarkModel");

const {
    validatePost,
    validateFeed,
    invalid
} = require("../validators/literaryPostValidator");

const PAGE_SIZE = 20;

const fields = `
    CAST(p.id AS CHAR) AS postId,
    CAST(p.user_id AS CHAR) AS userId,
    CAST(p.category_id AS CHAR) AS categoryId,
    p.section,
    p.title,
    p.content,
    p.status,
    p.visibility,
    p.published_at AS publishedAt,
    p.created_at AS createdAt,
    p.updated_at AS updatedAt,
    u.username AS authorUsername,
    c.name AS categoryName
`;

const joins = `
    JOIN users u ON u.id = p.user_id
    LEFT JOIN literary_categories c
      ON c.id = p.category_id
`;

const readable = `
    p.status = 'published'
    AND u.status = 'active'
    AND u.email_verified_at IS NOT NULL
    AND (
        p.visibility = 'public'
        OR p.user_id = ?
        OR (
            p.visibility = 'followers'
            AND EXISTS (
                SELECT 1
                FROM user_follows f
                WHERE f.follower_id = ?
                  AND f.following_id = p.user_id
            )
        )
    )
`;

async function checkCategory(connection, data) {
    if (data.categoryId === null) {
        return;
    }

    const [rows] = await connection.execute(`
        SELECT id
        FROM literary_categories
        WHERE id = ?
          AND section = ?
          AND is_active = TRUE
        FOR UPDATE
    `, [data.categoryId, data.section]);

    if (!rows.length) {
        invalid();
    }
}

async function lockOwnedPost(connection, userId, postId) {
    checkIds(userId, postId);

    const [rows] = await connection.execute(`
        SELECT
            CAST(id AS CHAR) AS postId,
            section,
            status
        FROM literary_posts
        WHERE id = ?
          AND user_id = ?
          AND status <> 'deleted'
        FOR UPDATE
    `, [postId, userId]);

    if (!rows.length) {
        fail("LIBRARY_STORY_NOT_FOUND");
    }

    return rows[0];
}

async function createPost(userId, input) {
    checkIds(userId);

    const data = validatePost(input);

    return transaction(async connection => {
        await lockUser(connection, userId);
        await checkCategory(connection, data);

        await connection.execute(`
            INSERT INTO literary_posts (
                user_id,
                category_id,
                section,
                title,
                content,
                visibility,
                status
            )
            VALUES (?, ?, ?, ?, ?, ?, 'draft')
        `, [
            userId,
            data.categoryId,
            data.section,
            data.title,
            data.content,
            data.visibility
        ]);

        const [rows] = await connection.query(`
            SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id
        `);

        return {
            postId: rows[0].id,
            ...data,
            status: "draft"
        };
    });
}

async function updatePost(userId, postId, input) {
    const data = validatePost(input);

    return transaction(async connection => {
        await lockUser(connection, userId);

        const post = await lockOwnedPost(
            connection, userId, postId
        );

        if (
            post.status === "hidden" ||
            post.section !== data.section
        ) {
            invalid();
        }

        await checkCategory(connection, data);

        await connection.execute(`
            UPDATE literary_posts
            SET category_id = ?,
                title = ?,
                content = ?,
                visibility = ?
            WHERE id = ?
              AND user_id = ?
        `, [
            data.categoryId,
            data.title,
            data.content,
            data.visibility,
            postId,
            userId
        ]);

        return {
            postId,
            ...data,
            status: post.status
        };
    });
}

async function publishPost(userId, postId) {
    return transaction(async connection => {
        await lockUser(connection, userId);

        const post = await lockOwnedPost(
            connection, userId, postId
        );

        if (post.status !== "draft") {
            invalid();
        }

        await connection.execute(`
            UPDATE literary_posts
            SET status = 'published',
                published_at = UTC_TIMESTAMP()
            WHERE id = ?
        `, [postId]);

        return {
            postId,
            status: "published"
        };
    });
}

async function deletePost(userId, postId) {
    return transaction(async connection => {
        await lockUser(connection, userId);

        await lockOwnedPost(
            connection, userId, postId
        );

        await connection.execute(`
            UPDATE literary_posts
            SET status = 'deleted'
            WHERE id = ?
        `, [postId]);

        return {
            postId,
            status: "deleted"
        };
    });
}

async function listFeed(userId, query = {}) {
    checkIds(userId);

    const { section, categoryId, page } =
        validateFeed(query);

    const offset = (page - 1) * PAGE_SIZE;

    const [rows] = await pool.execute(`
        SELECT ${fields}
        FROM literary_posts p
        ${joins}
        WHERE ${readable}
          AND (? IS NULL OR p.section = ?)
          AND (? IS NULL OR p.category_id = ?)
        ORDER BY p.published_at DESC, p.id DESC
        LIMIT ? OFFSET ?
    `, [
        userId,
        userId,
        section,
        section,
        categoryId,
        categoryId,
        PAGE_SIZE + 1,
        offset
    ]);

    return {
        page,
        pageSize: PAGE_SIZE,
        hasMore: rows.length > PAGE_SIZE,
        posts: rows.slice(0, PAGE_SIZE)
    };
}

async function listMyPosts(userId, query = {}) {
    checkIds(userId);

    const { section, categoryId, page } =
        validateFeed(query);

    const offset = (page - 1) * PAGE_SIZE;

    const [rows] = await pool.execute(`
        SELECT ${fields}
        FROM literary_posts p
        ${joins}
        WHERE p.user_id = ?
          AND p.status <> 'deleted'
          AND (? IS NULL OR p.section = ?)
          AND (? IS NULL OR p.category_id = ?)
        ORDER BY p.updated_at DESC, p.id DESC
        LIMIT ? OFFSET ?
    `, [
        userId,
        section,
        section,
        categoryId,
        categoryId,
        PAGE_SIZE + 1,
        offset
    ]);

    return {
        page,
        pageSize: PAGE_SIZE,
        hasMore: rows.length > PAGE_SIZE,
        posts: rows.slice(0, PAGE_SIZE)
    };
}

async function getPost(userId, postId) {
    checkIds(userId, postId);

    const [rows] = await pool.execute(`
        SELECT ${fields}
        FROM literary_posts p
        ${joins}
        WHERE p.id = ?
          AND (
              (
                  p.user_id = ?
                  AND p.status <> 'deleted'
              )
              OR (${readable})
          )
    `, [
        postId,
        userId,
        userId,
        userId
    ]);

    if (!rows.length) {
        fail("LIBRARY_STORY_NOT_FOUND");
    }

    return rows[0];
}

async function listCategories() {
    const [rows] = await pool.execute(`
        SELECT
            CAST(id AS CHAR) AS categoryId,
            section,
            name,
            slug
        FROM literary_categories
        WHERE is_active = TRUE
        ORDER BY section, name
    `);

    return rows;
}

async function listProfileWritings(userId, targetId, query = {}) {
    checkIds(userId, targetId);

    const { section, categoryId, page } = validateFeed(query);
    const offset = (page - 1) * PAGE_SIZE;

    const [rows] = await pool.execute(`
        SELECT ${fields}
        FROM literary_posts p
        ${joins}
        JOIN profiles pr ON pr.user_id = p.user_id
        WHERE ${readable}
          AND p.user_id = ?
          AND (
              p.user_id = ?
              OR (
                  pr.is_public = TRUE
                  AND pr.show_writing_activity = TRUE
              )
          )
          AND (? IS NULL OR p.section = ?)
          AND (? IS NULL OR p.category_id = ?)
        ORDER BY p.published_at DESC, p.id DESC
        LIMIT ? OFFSET ?
    `, [
        userId,
        userId,
        targetId,
        userId,
        section,
        section,
        categoryId,
        categoryId,
        PAGE_SIZE + 1,
        offset
    ]);

    return {
        page,
        pageSize: PAGE_SIZE,
        hasMore: rows.length > PAGE_SIZE,
        posts: rows.slice(0, PAGE_SIZE)
    };
}

module.exports = {
    listProfileWritings,
    createPost,
    updatePost,
    publishPost,
    deletePost,
    listFeed,
    listMyPosts,
    getPost,
    listCategories
};
