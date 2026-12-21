"use strict";

const {
    checkLibraryStoryAccess
} = require("./storyLibraryAccessModel");

const pool = require("../config/db");

const {
    validateCollection
} = require("../validators/storyLibraryValidator");

const {
    transaction,
    lockUser,

    checkIds,
    fail
} = require("./storyBookmarkModel");

function checkCollectionInput(input) {
    const validated = validateCollection(input);

    if (!validated) {
        fail("INVALID_LIBRARY_INPUT");
    }

    return validated;
}

async function lockCollection(
    connection, userId, collectionId
) {
    const [rows] = await connection.execute(`
        SELECT id
        FROM story_collections
        WHERE id = ?
          AND user_id = ?
        FOR UPDATE
    `, [collectionId, userId]);

    if (!rows.length) {
        fail("COLLECTION_NOT_FOUND");
    }
}

async function checkName(
    connection, userId, name, excludedId = null
) {
    const [rows] = await connection.execute(`
        SELECT id
        FROM story_collections
        WHERE user_id = ?
          AND name = ?
          AND (? IS NULL OR id <> ?)
        LIMIT 1
    `, [userId, name, excludedId, excludedId]);

    if (rows.length) {
        fail("COLLECTION_NAME_EXISTS");
    }
}

async function createCollection(userId, input) {
    checkIds(userId);

    const { name, description } =
        checkCollectionInput(input);

    return transaction(async connection => {
        await lockUser(connection, userId);

        await checkName(connection, userId, name);

        const [result] = await connection.execute(`
            INSERT INTO story_collections
                (user_id, name, description)
            VALUES (?, ?, ?)
        `, [userId, name, description]);

        return {
            collectionId: String(result.insertId),
            name,
            description
        };
    });
}

async function updateCollection(
    userId, collectionId, input
) {
    checkIds(userId, collectionId);

    const { name, description } =
        checkCollectionInput(input);

    return transaction(async connection => {
        await lockUser(connection, userId);

        await lockCollection(
            connection, userId, collectionId
        );

        await checkName(
            connection, userId, name, collectionId
        );

        await connection.execute(`
            UPDATE story_collections
            SET name = ?, description = ?
            WHERE id = ?
              AND user_id = ?
        `, [
            name, description, collectionId, userId
        ]);

        return { collectionId, name, description };
    });
}

async function deleteCollection(userId, collectionId) {
    checkIds(userId, collectionId);

    return transaction(async connection => {
        await lockUser(connection, userId);

        await lockCollection(
            connection, userId, collectionId
        );

        await connection.execute(`
            DELETE FROM story_collections
            WHERE id = ?
              AND user_id = ?
        `, [collectionId, userId]);

        return { collectionId, deleted: true };
    });
}

async function addStory(
    userId, collectionId, storyId
) {
    checkIds(userId, collectionId, storyId);

    return transaction(async connection => {
        await lockUser(connection, userId);

        await lockCollection(
            connection, userId, collectionId
        );

        await checkLibraryStoryAccess(
            connection, userId, storyId
        );

        const [rows] = await connection.execute(`
            SELECT id
            FROM story_collection_items
            WHERE collection_id = ?
              AND story_id = ?
        `, [collectionId, storyId]);

        if (rows.length) {
            return {
                collectionId,
                storyId,
                added: true,
                created: false
            };
        }

        await connection.execute(`
            INSERT INTO story_collection_items
                (collection_id, story_id)
            VALUES (?, ?)
        `, [collectionId, storyId]);

        await connection.execute(`
            UPDATE story_collections
            SET updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `, [collectionId]);

        return {
            collectionId,
            storyId,
            added: true,
            created: true
        };
    });
}

async function removeStory(
    userId, collectionId, storyId
) {
    checkIds(userId, collectionId, storyId);

    return transaction(async connection => {
        await lockUser(connection, userId);

        await lockCollection(
            connection, userId, collectionId
        );

        const [result] = await connection.execute(`
            DELETE FROM story_collection_items
            WHERE collection_id = ?
              AND story_id = ?
        `, [collectionId, storyId]);

        if (result.affectedRows > 0) {
            await connection.execute(`
                UPDATE story_collections
                SET updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `, [collectionId]);
        }

        return {
            collectionId,
            storyId,
            removed: result.affectedRows > 0
        };
    });
}

module.exports = {
    createCollection,
    updateCollection,
    deleteCollection,
    addStory,
    removeStory
};
