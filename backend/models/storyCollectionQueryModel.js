"use strict";

const pool = require("../config/db");

const {
    checkIds,
    fail
} = require("./storyBookmarkModel");

const PAGE_SIZE = 20;

function checkPage(page) {
    if (
        !Number.isInteger(page) ||
        page < 1 ||
        page > 9999
    ) {
        fail("INVALID_LIBRARY_INPUT");
    }
}

async function listCollections(userId, page = 1) {
    checkIds(userId);
    checkPage(page);

    const [rows] = await pool.execute(`
        SELECT
            CAST(c.id AS CHAR) AS collectionId,
            c.name,
            c.description,
            c.created_at AS createdAt,
            c.updated_at AS updatedAt,
            (
                SELECT COUNT(*)
                FROM story_collection_items i
                JOIN ai_stories s ON s.id = i.story_id
                WHERE i.collection_id = c.id
                  AND s.user_id = c.user_id
                  AND s.status = 'active'
            ) AS storyCount
        FROM story_collections c
        WHERE c.user_id = ?
        ORDER BY c.updated_at DESC, c.id DESC
        LIMIT ? OFFSET ?
    `, [
        userId,
        PAGE_SIZE + 1,
        (page - 1) * PAGE_SIZE
    ]);

    return {
        page,
        pageSize: PAGE_SIZE,
        hasMore: rows.length > PAGE_SIZE,
        collections: rows.slice(0, PAGE_SIZE).map(
            row => ({
                ...row,
                storyCount: Number(row.storyCount)
            })
        )
    };
}

async function getCollection(
    userId, collectionId, page = 1
) {
    checkIds(userId, collectionId);
    checkPage(page);

    const [collections] = await pool.execute(`
        SELECT
            CAST(id AS CHAR) AS collectionId,
            name,
            description,
            created_at AS createdAt,
            updated_at AS updatedAt
        FROM story_collections
        WHERE id = ?
          AND user_id = ?
    `, [collectionId, userId]);

    if (!collections.length) {
        fail("COLLECTION_NOT_FOUND");
    }

    const [rows] = await pool.execute(`
        SELECT
            CAST(s.id AS CHAR) AS storyId,
            s.title,
            s.description,
            s.story_type AS storyType,
            s.language,
            s.story_length AS length,
            i.added_at AS addedAt
        FROM story_collection_items i
        JOIN story_collections c
            ON c.id = i.collection_id
        JOIN ai_stories s
            ON s.id = i.story_id
        WHERE i.collection_id = ?
          AND c.user_id = ?
          AND s.user_id = ?
          AND s.status = 'active'
        ORDER BY i.added_at DESC, i.id DESC
        LIMIT ? OFFSET ?
    `, [
        collectionId,
        userId,
        userId,
        PAGE_SIZE + 1,
        (page - 1) * PAGE_SIZE
    ]);

    return {
        collection: collections[0],
        page,
        pageSize: PAGE_SIZE,
        hasMore: rows.length > PAGE_SIZE,
        stories: rows.slice(0, PAGE_SIZE)
    };
}

module.exports = {
    listCollections,
    getCollection
};
