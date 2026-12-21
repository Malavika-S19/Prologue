"use strict";

const pool = require("../config/db");

const {
    validateId
} = require("../validators/storyLibraryValidator");

function fail(code) {
    throw Object.assign(new Error(code), { code });
}

function checkIds(...ids) {
    if (!ids.every(validateId)) {
        fail("INVALID_LIBRARY_INPUT");
    }
}

async function transaction(work) {
    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        const result = await work(connection);

        await connection.commit();

        return result;
    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
}

async function lockUser(connection, userId) {
    const [rows] = await connection.execute(`
        SELECT id
        FROM users
        WHERE id = ?
          AND status = 'active'
          AND email_verified_at IS NOT NULL
        FOR UPDATE
    `, [userId]);

    if (!rows.length) {
        fail("LIBRARY_USER_INELIGIBLE");
    }
}

async function checkStory(connection, userId, storyId) {
    const [rows] = await connection.execute(`
        SELECT id
        FROM ai_stories
        WHERE id = ?
          AND user_id = ?
          AND status = 'active'
        FOR UPDATE
    `, [storyId, userId]);

    if (!rows.length) {
        fail("LIBRARY_STORY_NOT_FOUND");
    }
}

async function addBookmark(userId, storyId) {
    checkIds(userId, storyId);

    return transaction(async connection => {
        await lockUser(connection, userId);
        const {
            checkLibraryStoryAccess
        } = require("./storyLibraryAccessModel");

        await checkLibraryStoryAccess(
            connection, userId, storyId
        );

        const [rows] = await connection.execute(`
            SELECT CAST(id AS CHAR) AS bookmarkId
            FROM story_bookmarks
            WHERE user_id = ?
              AND story_id = ?
        `, [userId, storyId]);

        if (rows.length) {
            return {
                bookmarkId: rows[0].bookmarkId,
                storyId,
                saved: true,
                created: false
            };
        }

        const [result] = await connection.execute(`
            INSERT INTO story_bookmarks
                (user_id, story_id)
            VALUES (?, ?)
        `, [userId, storyId]);

        return {
            bookmarkId: String(result.insertId),
            storyId,
            saved: true,
            created: true
        };
    });
}

async function removeBookmark(userId, storyId) {
    checkIds(userId, storyId);

    return transaction(async connection => {
        await lockUser(connection, userId);

        const [result] = await connection.execute(`
            DELETE FROM story_bookmarks
            WHERE user_id = ?
              AND story_id = ?
        `, [userId, storyId]);

        return {
            storyId,
            saved: false,
            removed: result.affectedRows > 0
        };
    });
}

async function listBookmarks(userId, page = 1) {
    checkIds(userId);

    if (
        !Number.isInteger(page) ||
        page < 1 ||
        page > 9999
    ) {
        fail("INVALID_LIBRARY_INPUT");
    }

    const pageSize = 20;

    const [rows] = await pool.execute(`
        SELECT
            CAST(b.id AS CHAR) AS bookmarkId,
            CAST(s.id AS CHAR) AS storyId,
            CASE WHEN s.user_id = b.user_id
                THEN s.title ELSE pd.title END AS title,
            CASE WHEN s.user_id = b.user_id
                THEN s.description ELSE pd.description END AS description,
            CASE WHEN s.user_id = b.user_id
                THEN s.story_type ELSE pd.story_type END AS storyType,
            CASE WHEN s.user_id = b.user_id
                THEN s.language ELSE pd.language END AS language,
            CASE WHEN s.user_id = b.user_id
                THEN s.story_length ELSE pd.story_length END AS length,
            b.created_at AS savedAt
        FROM story_bookmarks b
        JOIN ai_stories s ON s.id = b.story_id
        JOIN users author
          ON author.id = s.user_id
        LEFT JOIN story_publications pub
          ON pub.story_id = s.id
         AND pub.status = 'published'
        LEFT JOIN story_publication_details pd
          ON pd.publication_id = pub.id
        WHERE b.user_id = ?
          AND (
        s.user_id = b.user_id
        OR (
            s.visibility = 'public'
            AND author.status = 'active'
            AND author.email_verified_at IS NOT NULL
            AND pd.publication_id IS NOT NULL
        )
    )
          AND s.status = 'active'
        ORDER BY b.created_at DESC, b.id DESC
        LIMIT ? OFFSET ?
    `, [
        userId,
        pageSize + 1,
        (page - 1) * pageSize
    ]);

    return {
        page,
        pageSize,
        hasMore: rows.length > pageSize,
        stories: rows.slice(0, pageSize)
    };
}

module.exports = {
    addBookmark,
    removeBookmark,
    listBookmarks,
    transaction,
    lockUser,
    checkStory,
    checkIds,
    fail
};
