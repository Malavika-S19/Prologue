"use strict";

const {
    transaction, lockUser, checkIds, fail
} = require("./storyBookmarkModel");

const {
    checkPostAccess
} = require("./literaryAccessModel");

const {
    text, invalid
} = require("../validators/literaryPostValidator");

const {
    validBody, validatePage
} = require("../validators/storyReadingValidator");

function validateComment(input) {
    if (!validBody(input, ["content"])) invalid();
    return text(input.content, 2000);
}

async function createComment(userId, postId, input) {
    checkIds(userId, postId);

    const content = validateComment(input);

    return transaction(async connection => {
        await lockUser(connection, userId);
        await checkPostAccess(connection, userId, postId);

        await connection.execute(`
            INSERT INTO literary_comments
                (post_id, user_id, content)
            VALUES (?, ?, ?)
        `, [postId, userId, content]);

        const [rows] = await connection.query(`
            SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id
        `);

        return {
            commentId: rows[0].id,
            postId,
            userId,
            content,
            status: "active"
        };
    });
}

async function listComments(userId, postId, pageInput) {
    checkIds(userId, postId);

    const page = validatePage(pageInput);
    if (!page) invalid();

    return transaction(async connection => {
        await lockUser(connection, userId);
        await checkPostAccess(connection, userId, postId);

        const [rows] = await connection.execute(`
            SELECT
                CAST(c.id AS CHAR) AS commentId,
                CAST(c.user_id AS CHAR) AS userId,
                c.content,
                u.username AS authorUsername,
                c.created_at AS createdAt,
                c.updated_at AS updatedAt
            FROM literary_comments c
            JOIN users u ON u.id = c.user_id
            WHERE c.post_id = ?
              AND c.status = 'active'
              AND u.status = 'active'
              AND u.email_verified_at IS NOT NULL
            ORDER BY c.created_at DESC, c.id DESC
            LIMIT 21 OFFSET ?
        `, [postId, (page - 1) * 20]);

        return {
            page,
            pageSize: 20,
            hasMore: rows.length > 20,
            comments: rows.slice(0, 20)
        };
    });
}

async function updateComment(userId, postId, commentId, input) {
    checkIds(userId, postId, commentId);

    const content = validateComment(input);

    return transaction(async connection => {
        await lockUser(connection, userId);
        await checkPostAccess(connection, userId, postId);

        const [rows] = await connection.execute(`
            SELECT id FROM literary_comments
            WHERE id = ?
              AND post_id = ?
              AND user_id = ?
              AND status = 'active'
            FOR UPDATE
        `, [commentId, postId, userId]);

        if (!rows.length) fail("LIBRARY_STORY_NOT_FOUND");

        await connection.execute(`
            UPDATE literary_comments
            SET content = ?
            WHERE id = ?
        `, [content, commentId]);

        return { commentId, postId, content };
    });
}

async function deleteComment(userId, postId, commentId) {
    checkIds(userId, postId, commentId);

    return transaction(async connection => {
        await lockUser(connection, userId);

        const [result] = await connection.execute(`
            UPDATE literary_comments
            SET status = 'deleted'
            WHERE id = ?
              AND post_id = ?
              AND user_id = ?
              AND status <> 'deleted'
        `, [commentId, postId, userId]);

        if (!result.affectedRows) {
            fail("LIBRARY_STORY_NOT_FOUND");
        }

        return { commentId, status: "deleted" };
    });
}

module.exports = {
    createComment,
    listComments,
    updateComment,
    deleteComment
};
