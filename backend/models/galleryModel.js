"use strict";

const pool = require("../config/db");

const {
    transaction,
    lockUser,
    checkIds,
    fail
} = require("./storyBookmarkModel");

const {
    validateCard
} = require("../validators/galleryValidator");

const {
    validateFeed
} = require("../validators/literaryPostValidator");

const PAGE_SIZE = 20;

const fields = `
    CAST(p.id AS CHAR) AS postId,
    CAST(p.user_id AS CHAR) AS userId,
    CAST(p.category_id AS CHAR) AS categoryId,
    CAST(d.template_id AS CHAR) AS templateId,
    p.content,
    p.status,
    p.visibility,
    p.published_at AS publishedAt,
    p.created_at AS createdAt,
    p.updated_at AS updatedAt,
    u.username AS authorUsername,
    c.name AS categoryName,
    t.name AS templateName,
    d.caption,
    d.attribution,
    COALESCE(d.background_color, t.background_color)
        AS backgroundColor,
    COALESCE(d.text_color, t.text_color)
        AS textColor,
    COALESCE(d.font_family, t.font_family)
        AS fontFamily,
    d.text_alignment AS textAlignment
`;

const joins = `
    JOIN gallery_card_details d ON d.post_id = p.id
    JOIN gallery_templates t ON t.id = d.template_id
    JOIN users u ON u.id = p.user_id
    JOIN literary_categories c ON c.id = p.category_id
`;

const readable = `
    p.section = 'gallery'
    AND p.status = 'published'
    AND u.status = 'active'
    AND u.email_verified_at IS NOT NULL
    AND (
        p.visibility = 'public'
        OR p.user_id = CAST(? AS UNSIGNED)
        OR (
            p.visibility = 'followers'
            AND EXISTS (
                SELECT 1 FROM user_follows f
                WHERE f.follower_id = CAST(? AS UNSIGNED)
                  AND f.following_id = p.user_id
            )
        )
    )
`;

async function checkReferences(connection, data) {
    const [categories] = await connection.execute(`
        SELECT id FROM literary_categories
        WHERE id = CAST(? AS UNSIGNED)
          AND section = 'gallery'
          AND is_active = TRUE
        FOR UPDATE
    `, [data.categoryId]);

    if (!categories.length) {
        fail("INVALID_PUBLICATION_INPUT");
    }

    const [templates] = await connection.execute(`
        SELECT id FROM gallery_templates
        WHERE id = CAST(? AS UNSIGNED)
          AND is_active = TRUE
        FOR UPDATE
    `, [data.templateId]);

    if (!templates.length) {
        fail("INVALID_PUBLICATION_INPUT");
    }
}

async function listTemplates() {
    const [rows] = await pool.query(`
        SELECT
            CAST(id AS CHAR) AS templateId,
            name,
            slug,
            background_color AS backgroundColor,
            text_color AS textColor,
            font_family AS fontFamily
        FROM gallery_templates
        WHERE is_active = TRUE
        ORDER BY id
    `);

    return rows;
}

async function listCategories() {
    const [rows] = await pool.query(`
        SELECT
            CAST(id AS CHAR) AS categoryId,
            name,
            slug
        FROM literary_categories
        WHERE section = 'gallery'
          AND is_active = TRUE
        ORDER BY name
    `);

    return rows;
}

async function createCard(userId, input) {
    checkIds(userId);

    const data = validateCard(input);

    return transaction(async connection => {
        await lockUser(connection, userId);
        await checkReferences(connection, data);

        await connection.execute(`
            INSERT INTO literary_posts (
                user_id,
                category_id,
                section,
                content,
                visibility,
                status
            )
            VALUES (?, ?, 'gallery', ?, ?, 'draft')
        `, [
            userId,
            data.categoryId,
            data.content,
            data.visibility
        ]);

        const [rows] = await connection.query(`
            SELECT CAST(LAST_INSERT_ID() AS CHAR) AS postId
        `);

        const postId = rows[0].postId;

        await connection.execute(`
            INSERT INTO gallery_card_details (
                post_id,
                template_id,
                caption,
                attribution,
                background_color,
                text_color,
                font_family,
                text_alignment
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `, [
            postId,
            data.templateId,
            data.caption,
            data.attribution,
            data.backgroundColor,
            data.textColor,
            data.fontFamily,
            data.textAlignment
        ]);

        return {
            postId,
            ...data,
            status: "draft"
        };
    });
}

async function updateCard(userId, postId, input) {
    checkIds(userId, postId);

    const data = validateCard(input);

    return transaction(async connection => {
        await lockUser(connection, userId);

        const [rows] = await connection.execute(`
            SELECT p.id, p.status
            FROM literary_posts p
            JOIN gallery_card_details d ON d.post_id = p.id
            WHERE p.id = CAST(? AS UNSIGNED)
              AND p.user_id = CAST(? AS UNSIGNED)
              AND p.section = 'gallery'
              AND p.status IN ('draft', 'published')
            FOR UPDATE
        `, [postId, userId]);

        if (!rows.length) {
            fail("LIBRARY_STORY_NOT_FOUND");
        }

        await checkReferences(connection, data);

        await connection.execute(`
            UPDATE literary_posts
            SET category_id = CAST(? AS UNSIGNED),
                content = ?,
                visibility = ?,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = CAST(? AS UNSIGNED)
        `, [
            data.categoryId,
            data.content,
            data.visibility,
            postId
        ]);

        await connection.execute(`
            UPDATE gallery_card_details
            SET template_id = CAST(? AS UNSIGNED),
                caption = ?,
                attribution = ?,
                background_color = ?,
                text_color = ?,
                font_family = ?,
                text_alignment = ?
            WHERE post_id = CAST(? AS UNSIGNED)
        `, [
            data.templateId,
            data.caption,
            data.attribution,
            data.backgroundColor,
            data.textColor,
            data.fontFamily,
            data.textAlignment,
            postId
        ]);

        return {
            postId,
            ...data,
            status: rows[0].status
        };
    });
}

async function getCard(userId, postId) {
    checkIds(userId, postId);

    const [rows] = await pool.execute(`
        SELECT ${fields}
        FROM literary_posts p
        ${joins}
        WHERE p.id = CAST(? AS UNSIGNED)
          AND p.section = 'gallery'
          AND (
              (
                  p.user_id = CAST(? AS UNSIGNED)
                  AND p.status <> 'deleted'
              )
              OR (${readable})
          )
    `, [postId, userId, userId, userId]);

    if (!rows.length) {
        fail("LIBRARY_STORY_NOT_FOUND");
    }

    return rows[0];
}

async function listCards(userId, query = {}, mine = false) {
    checkIds(userId);

    const { categoryId, page } = validateFeed(query);

    const offset = (page - 1) * PAGE_SIZE;

    const condition = mine
        ? `p.section = 'gallery'
           AND p.user_id = CAST(? AS UNSIGNED)
           AND p.status <> 'deleted'`
        : readable;

    const params = mine
        ? [userId]
        : [userId, userId];

    const [rows] = await pool.execute(`
        SELECT ${fields}
        FROM literary_posts p
        ${joins}
        WHERE ${condition}
          AND (? IS NULL OR p.category_id = CAST(? AS UNSIGNED))
        ORDER BY ${
            mine ? "p.updated_at" : "p.published_at"
        } DESC, p.id DESC
        LIMIT ? OFFSET ?
    `, [
        ...params,
        categoryId,
        categoryId,
        PAGE_SIZE + 1,
        offset
    ]);

    return {
        page,
        pageSize: PAGE_SIZE,
        hasMore: rows.length > PAGE_SIZE,
        cards: rows.slice(0, PAGE_SIZE)
    };
}

async function listFeatured() {
    const [rows] = await pool.query(`
        SELECT ${fields}
        FROM literary_featured f
        JOIN literary_posts p ON p.id = f.post_id
        ${joins}
        WHERE p.section = 'gallery'
          AND p.status = 'published'
          AND p.visibility = 'public'
          AND u.status = 'active'
          AND u.email_verified_at IS NOT NULL
        ORDER BY f.display_order, p.id DESC
        LIMIT 20
    `);

    return rows;
}

module.exports = {
    listTemplates,
    listCategories,
    createCard,
    updateCard,
    getCard,
    listCards,
    listFeatured
};
