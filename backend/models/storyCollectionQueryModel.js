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
        JOIN users author
          ON author.id = s.user_id
        LEFT JOIN story_publications pub
          ON pub.story_id = s.id
         AND pub.status = 'published'
        LEFT JOIN story_publication_details pd
          ON pd.publication_id = pub.id
                WHERE i.collection_id = c.id
                  AND (
        s.user_id = c.user_id
        OR (
            s.visibility = 'public'
            AND author.status = 'active'
            AND author.email_verified_at IS NOT NULL
            AND pd.publication_id IS NOT NULL
        )
    )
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
            CASE WHEN s.user_id = c.user_id
                THEN s.title ELSE pd.title END AS title,
            CASE WHEN s.user_id = c.user_id
                THEN s.description ELSE pd.description END AS description,
            CASE WHEN s.user_id = c.user_id
                THEN s.story_type ELSE pd.story_type END AS storyType,
            CASE WHEN s.user_id = c.user_id
                THEN s.language ELSE pd.language END AS language,
            CASE WHEN s.user_id = c.user_id
                THEN s.story_length ELSE pd.story_length END AS length,
            i.added_at AS addedAt
        FROM story_collection_items i
        JOIN story_collections c
            ON c.id = i.collection_id
        JOIN ai_stories s
            ON s.id = i.story_id
        JOIN users author
          ON author.id = s.user_id
        LEFT JOIN story_publications pub
          ON pub.story_id = s.id
         AND pub.status = 'published'
        LEFT JOIN story_publication_details pd
          ON pd.publication_id = pub.id
        WHERE i.collection_id = ?
          AND c.user_id = ?
          AND (
        s.user_id = c.user_id
        OR (
            s.visibility = 'public'
            AND author.status = 'active'
            AND author.email_verified_at IS NOT NULL
            AND pd.publication_id IS NOT NULL
        )
    )
          AND s.status = 'active'
        ORDER BY i.added_at DESC, i.id DESC
        LIMIT ? OFFSET ?
    `, [
        collectionId,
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
