"use strict";

const pool = require("../config/db");

const {
    transaction,
    checkIds,
    fail
} = require("./storyBookmarkModel");

const {
    lockModerator
} = require("./storyModerationModel");

const {
    normalizeText
} = require("../validators/storyPublicationValidator");

const {
    validBody
} = require("../validators/storyReadingValidator");

const publicJoins = `
    JOIN story_publications p
      ON p.id = item.publication_id
    JOIN ai_stories s ON s.id = p.story_id
    JOIN users u ON u.id = s.user_id
    JOIN story_publication_details d
      ON d.publication_id = p.id
    JOIN story_publication_chapters c
      ON c.publication_id = p.id
     AND c.parent_snapshot_id IS NULL
`;

const publicCondition = `
    p.status = 'published'
    AND s.visibility = 'public'
    AND s.status = 'active'
    AND u.status = 'active'
    AND u.email_verified_at IS NOT NULL
`;

const publicFields = `
    CAST(p.id AS CHAR) AS publicationId,
    CAST(p.story_id AS CHAR) AS storyId,
    CAST(c.id AS CHAR) AS rootSnapshotId,
    d.title,
    d.description,
    d.genre,
    d.mood,
    d.story_type AS storyType,
    d.story_length AS storyLength,
    d.language,
    u.username AS authorUsername
`;

async function requireAdmin(connection, actorId) {
    checkIds(actorId);

    const [rows] = await connection.execute(`
        SELECT u.id
        FROM users u
        JOIN roles r ON r.id = u.role_id
        WHERE u.id = ?
          AND u.status = 'active'
          AND u.email_verified_at IS NOT NULL
          AND r.name = 'admin'
        FOR UPDATE
    `, [actorId]);

    if (!rows.length) {
        fail("PUBLICATION_MODERATION_FORBIDDEN");
    }
}

async function requirePublic(connection, publicationId) {
    checkIds(publicationId);

    const [rows] = await connection.execute(`
        SELECT p.id
        FROM story_publications p
        JOIN ai_stories s ON s.id = p.story_id
        JOIN users u ON u.id = s.user_id
        WHERE p.id = ?
          AND ${publicCondition}
        FOR UPDATE
    `, [publicationId]);

    if (!rows.length) {
        fail("PUBLICATION_NOT_FOUND");
    }
}

function validateOrder(input) {
    if (!validBody(input, ["displayOrder"])) {
        fail("INVALID_PUBLICATION_INPUT");
    }

    const order = input.displayOrder ?? 0;

    if (!Number.isInteger(order) ||
        order < 0 || order > 100000) {
        fail("INVALID_PUBLICATION_INPUT");
    }

    return order;
}

function validateCollection(input) {
    if (!validBody(input, [
        "name", "description", "isActive"
    ])) {
        fail("INVALID_PUBLICATION_INPUT");
    }

    const name = normalizeText(input.name, 150);

    const description =
        input.description == null ||
        input.description === ""
            ? null
            : normalizeText(input.description, 1000);

    const isActive = input.isActive ?? true;

    if (!name ||
        (input.description != null &&
         input.description !== "" &&
         !description) ||
        typeof isActive !== "boolean") {
        fail("INVALID_PUBLICATION_INPUT");
    }

    return { name, description, isActive };
}

async function setFeatured(actorId, publicationId, input) {
    checkIds(actorId, publicationId);
    const order = validateOrder(input);

    return transaction(async connection => {
        await requireAdmin(connection, actorId);
        await requirePublic(connection, publicationId);

        await connection.execute(`
            INSERT INTO story_featured
                (publication_id, display_order)
            VALUES (?, ?)
            ON DUPLICATE KEY UPDATE display_order = ?
        `, [publicationId, order, order]);

        return { publicationId, displayOrder: order };
    });
}

async function removeFeatured(actorId, publicationId) {
    checkIds(actorId, publicationId);

    return transaction(async connection => {
        await requireAdmin(connection, actorId);

        await connection.execute(`
            DELETE FROM story_featured
            WHERE publication_id = ?
        `, [publicationId]);

        return { publicationId, removed: true };
    });
}

async function createCollection(actorId, input) {
    const data = validateCollection(input);

    return transaction(async connection => {
        await requireAdmin(connection, actorId);

        const [result] = await connection.execute(`
            INSERT INTO story_curated_collections
                (name, description, is_active)
            VALUES (?, ?, ?)
        `, [data.name, data.description, data.isActive]);

        const [rows] = await connection.query(
            "SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id"
        );

        return { collectionId: rows[0].id, ...data };
    });
}

async function lockCollection(connection, collectionId) {
    checkIds(collectionId);

    const [rows] = await connection.execute(`
        SELECT id FROM story_curated_collections
        WHERE id = ?
        FOR UPDATE
    `, [collectionId]);

    if (!rows.length) {
        fail("PUBLICATION_NOT_FOUND");
    }
}

async function updateCollection(actorId, collectionId, input) {
    const data = validateCollection(input);

    return transaction(async connection => {
        await requireAdmin(connection, actorId);
        await lockCollection(connection, collectionId);

        await connection.execute(`
            UPDATE story_curated_collections
            SET name = ?, description = ?, is_active = ?
            WHERE id = ?
        `, [
            data.name,
            data.description,
            data.isActive,
            collectionId
        ]);

        return { collectionId, ...data };
    });
}

async function deleteCollection(actorId, collectionId) {
    return transaction(async connection => {
        await requireAdmin(connection, actorId);
        await lockCollection(connection, collectionId);

        await connection.execute(`
            DELETE FROM story_curated_collections
            WHERE id = ?
        `, [collectionId]);

        return { collectionId, removed: true };
    });
}

async function addItem(
    actorId, collectionId, publicationId, input
) {
    checkIds(collectionId, publicationId);
    const order = validateOrder(input);

    return transaction(async connection => {
        await requireAdmin(connection, actorId);
        await lockCollection(connection, collectionId);
        await requirePublic(connection, publicationId);

        await connection.execute(`
            INSERT INTO story_curated_items
                (collection_id, publication_id, display_order)
            VALUES (?, ?, ?)
            ON DUPLICATE KEY UPDATE display_order = ?
        `, [collectionId, publicationId, order, order]);

        return {
            collectionId,
            publicationId,
            displayOrder: order
        };
    });
}

async function removeItem(
    actorId, collectionId, publicationId
) {
    checkIds(collectionId, publicationId);

    return transaction(async connection => {
        await requireAdmin(connection, actorId);
        await lockCollection(connection, collectionId);

        await connection.execute(`
            DELETE FROM story_curated_items
            WHERE collection_id = ?
              AND publication_id = ?
        `, [collectionId, publicationId]);

        return { collectionId, publicationId, removed: true };
    });
}

async function listFeatured() {
    const [rows] = await pool.execute(`
        SELECT ${publicFields}
        FROM story_featured item
        ${publicJoins}
        WHERE ${publicCondition}
        ORDER BY item.display_order, p.id
        LIMIT 20
    `);

    return rows.map(row => ({
        ...row,
        aiGenerated: true
    }));
}

async function listCollections() {
    const [rows] = await pool.execute(`
        SELECT
            CAST(id AS CHAR) AS collectionId,
            name,
            description
        FROM story_curated_collections
        WHERE is_active = TRUE
        ORDER BY id DESC
        LIMIT 20
    `);

    return rows;
}

async function getCollection(collectionId) {
    checkIds(collectionId);

    const [rows] = await pool.execute(`
        SELECT
            CAST(cc.id AS CHAR) AS collectionId,
            cc.name,
            cc.description
        FROM story_curated_collections cc
        WHERE cc.id = ?
          AND cc.is_active = TRUE
    `, [collectionId]);

    if (!rows.length) {
        fail("PUBLICATION_NOT_FOUND");
    }

    const [stories] = await pool.execute(`
        SELECT ${publicFields}
        FROM story_curated_items item
        JOIN story_curated_collections cc
          ON cc.id = item.collection_id
        ${publicJoins}
        WHERE item.collection_id = ?
          AND cc.is_active = TRUE
          AND ${publicCondition}
        ORDER BY item.display_order, p.id
        LIMIT 100
    `, [collectionId]);

    return {
        ...rows[0],
        stories: stories.map(row => ({
            ...row,
            aiGenerated: true
        }))
    };
}

async function listAdminCollections(actorId) {
    return transaction(async connection => {
        await requireAdmin(connection, actorId);

        const [rows] = await connection.execute(`
            SELECT
                CAST(id AS CHAR) AS collectionId,
                name,
                description,
                is_active AS isActive
            FROM story_curated_collections
            ORDER BY id DESC
            LIMIT 100
        `);

        return rows;
    });
}

async function listAdminFeatured(actorId) {
    return transaction(async connection => {
        await requireAdmin(connection, actorId);

        const [rows] = await connection.execute(`
            SELECT
                CAST(p.id AS CHAR) AS publicationId,
                CAST(p.story_id AS CHAR) AS storyId,
                d.title,
                p.status,
                f.display_order AS displayOrder
            FROM story_featured f
            JOIN story_publications p
              ON p.id = f.publication_id
            JOIN story_publication_details d
              ON d.publication_id = p.id
            ORDER BY f.display_order, p.id
            LIMIT 100
        `);

        return rows;
    });
}

async function getAdminCollection(actorId, collectionId) {
    checkIds(collectionId);

    return transaction(async connection => {
        await requireAdmin(connection, actorId);
        await lockCollection(connection, collectionId);

        const [collections] = await connection.execute(`
            SELECT
                CAST(id AS CHAR) AS collectionId,
                name,
                description,
                is_active AS isActive
            FROM story_curated_collections
            WHERE id = ?
        `, [collectionId]);

        const [stories] = await connection.execute(`
            SELECT
                CAST(p.id AS CHAR) AS publicationId,
                CAST(p.story_id AS CHAR) AS storyId,
                d.title,
                p.status,
                i.display_order AS displayOrder
            FROM story_curated_items i
            JOIN story_publications p
              ON p.id = i.publication_id
            JOIN story_publication_details d
              ON d.publication_id = p.id
            WHERE i.collection_id = ?
            ORDER BY i.display_order, p.id
            LIMIT 100
        `, [collectionId]);

        return {
            ...collections[0],
            isActive: Boolean(collections[0].isActive),
            stories
        };
    });
}

module.exports = {
    listAdminFeatured,
    getAdminCollection,
    setFeatured,
    removeFeatured,
    createCollection,
    updateCollection,
    deleteCollection,
    addItem,
    removeItem,
    listFeatured,
    listCollections,
    getCollection,
    listAdminCollections
};
