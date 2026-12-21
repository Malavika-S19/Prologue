"use strict";

const pool = require("../config/db");

const {
    transaction, lockUser, checkIds, fail
} = require("./storyBookmarkModel");

const {
    text, invalid
} = require("../validators/literaryPostValidator");

const {
    validBody, validatePage
} = require("../validators/storyReadingValidator");

async function requireAdmin(connection, userId) {
    checkIds(userId);

    const [rows] = await connection.execute(`
        SELECT u.id
        FROM users u
        JOIN roles r ON r.id = u.role_id
        WHERE u.id = ?
          AND u.status = 'active'
          AND u.email_verified_at IS NOT NULL
          AND r.name = 'admin'
        FOR UPDATE
    `, [userId]);

    if (!rows.length) {
        fail("PUBLICATION_MODERATION_FORBIDDEN");
    }
}

async function setFeatured(userId, postId, input) {
    checkIds(userId, postId);

    if (!validBody(input, ["displayOrder"])) invalid();

    const order = input.displayOrder ?? 0;

    if (
        !Number.isInteger(order) ||
        order < 0 ||
        order > 100000
    ) invalid();

    return transaction(async connection => {
        await requireAdmin(connection, userId);

        const [rows] = await connection.execute(`
            SELECT p.id
            FROM literary_posts p
            JOIN users u ON u.id = p.user_id
            WHERE p.id = ?
              AND p.section IN ('writer', 'gallery')
              AND p.status = 'published'
              AND p.visibility = 'public'
              AND u.status = 'active'
              AND u.email_verified_at IS NOT NULL
            FOR UPDATE
        `, [postId]);

        if (!rows.length) {
            fail("LIBRARY_STORY_NOT_FOUND");
        }

        await connection.execute(`
            INSERT INTO literary_featured
                (post_id, display_order)
            VALUES (?, ?)
            ON DUPLICATE KEY UPDATE display_order = ?
        `, [postId, order, order]);

        return { postId, featured: true, displayOrder: order };
    });
}

async function removeFeatured(userId, postId) {
    checkIds(userId, postId);

    return transaction(async connection => {
        await requireAdmin(connection, userId);

        await connection.execute(`
            DELETE FROM literary_featured
            WHERE post_id = ?
        `, [postId]);

        return { postId, featured: false };
    });
}

async function listFeatured() {
    const [rows] = await pool.execute(`
        SELECT
            CAST(p.id AS CHAR) AS postId,
            CAST(p.user_id AS CHAR) AS userId,
            p.title,
            p.content,
            u.username AS authorUsername,
            f.display_order AS displayOrder
        FROM literary_featured f
        JOIN literary_posts p ON p.id = f.post_id
        JOIN users u ON u.id = p.user_id
        WHERE p.section = 'writer'
          AND p.status = 'published'
          AND p.visibility = 'public'
          AND u.status = 'active'
          AND u.email_verified_at IS NOT NULL
        ORDER BY f.display_order, p.id
        LIMIT 20
    `);

    return rows;
}

function validateDate(value) {
    if (
        typeof value !== "string" ||
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value)
    ) invalid();

    const date = new Date(value);

    if (
        !Number.isFinite(date.getTime()) ||
        date.toISOString() !== value.replace("Z", ".000Z") ||
        date.getUTCFullYear() < 1000
    ) invalid();

    return date;
}

function validateChallenge(input) {
    if (!validBody(input, [
        "title",
        "description",
        "startsAt",
        "endsAt"
    ])) invalid();

    const title = text(input.title, 200);
    const description = text(input.description, 10000);

    const start = validateDate(input.startsAt);
    const end = validateDate(input.endsAt);

    if (end <= start) invalid();

    return {
        title,
        description,
        startsAt: start.toISOString().slice(0, 19).replace("T", " "),
        endsAt: end.toISOString().slice(0, 19).replace("T", " ")
    };
}

async function createChallenge(userId, input) {
    const data = validateChallenge(input);

    return transaction(async connection => {
        await requireAdmin(connection, userId);

        await connection.execute(`
            INSERT INTO writing_challenges (
                title, description, starts_at,
                ends_at, created_by, status
            )
            VALUES (?, ?, ?, ?, ?, 'draft')
        `, [
            data.title,
            data.description,
            data.startsAt,
            data.endsAt,
            userId
        ]);

        const [rows] = await connection.query(`
            SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id
        `);

        return {
            challengeId: rows[0].id,
            ...data,
            status: "draft"
        };
    });
}

async function updateChallenge(userId, challengeId, input) {
    checkIds(userId, challengeId);

    const data = validateChallenge(input);

    return transaction(async connection => {
        await requireAdmin(connection, userId);

        const [rows] = await connection.execute(`
            SELECT status FROM writing_challenges
            WHERE id = ?
            FOR UPDATE
        `, [challengeId]);

        if (!rows.length) fail("LIBRARY_STORY_NOT_FOUND");
        if (rows[0].status !== "draft") invalid();

        await connection.execute(`
            UPDATE writing_challenges
            SET title = ?,
                description = ?,
                starts_at = ?,
                ends_at = ?
            WHERE id = ?
        `, [
            data.title,
            data.description,
            data.startsAt,
            data.endsAt,
            challengeId
        ]);

        return { challengeId, ...data, status: "draft" };
    });
}

async function setChallengeStatus(userId, challengeId, input) {
    checkIds(userId, challengeId);

    if (!validBody(input, ["status"])) invalid();

    const status = input.status;

    return transaction(async connection => {
        await requireAdmin(connection, userId);

        const [rows] = await connection.execute(`
            SELECT status,
                   ends_at > UTC_TIMESTAMP() AS notExpired
            FROM writing_challenges
            WHERE id = ?
            FOR UPDATE
        `, [challengeId]);

        if (!rows.length) fail("LIBRARY_STORY_NOT_FOUND");

        const transitions = {
            draft: ["published", "cancelled"],
            published: ["closed", "cancelled"],
            closed: [],
            cancelled: []
        };

        if (!transitions[rows[0].status].includes(status)) {
            invalid();
        }

        if (status === "published" && !rows[0].notExpired) {
            invalid();
        }

        await connection.execute(`
            UPDATE writing_challenges
            SET status = ?
            WHERE id = ?
        `, [status, challengeId]);

        return { challengeId, status };
    });
}

async function listChallenges(pageInput) {
    const page = validatePage(pageInput);
    if (!page) invalid();

    const [rows] = await pool.execute(`
        SELECT
            CAST(id AS CHAR) AS challengeId,
            title,
            description,
            starts_at AS startsAt,
            ends_at AS endsAt,
            CASE
                WHEN status = 'published'
                 AND ends_at <= UTC_TIMESTAMP()
                THEN 'closed'
                ELSE status
            END AS status
        FROM writing_challenges
        WHERE status IN ('published','closed')
        ORDER BY starts_at DESC, id DESC
        LIMIT 21 OFFSET ?
    `, [(page - 1) * 20]);

    return {
        page,
        pageSize: 20,
        hasMore: rows.length > 20,
        challenges: rows.slice(0, 20)
    };
}

async function submitEntry(userId, challengeId, input) {
    if (!validBody(input, ["postId"])) invalid();

    const postId = input.postId;

    checkIds(userId, challengeId, postId);

    return transaction(async connection => {
        await lockUser(connection, userId);

        const [challenges] = await connection.execute(`
            SELECT id
            FROM writing_challenges
            WHERE id = ?
              AND status = 'published'
              AND starts_at <= UTC_TIMESTAMP()
              AND ends_at > UTC_TIMESTAMP()
            FOR UPDATE
        `, [challengeId]);

        if (!challenges.length) invalid();

        const [posts] = await connection.execute(`
            SELECT id
            FROM literary_posts
            WHERE id = ?
              AND user_id = ?
              AND section = 'writer'
              AND status = 'published'
              AND visibility = 'public'
            FOR UPDATE
        `, [postId, userId]);

        if (!posts.length) fail("LIBRARY_STORY_NOT_FOUND");

        await connection.execute(`
            INSERT INTO writing_challenge_entries
                (challenge_id, post_id)
            VALUES (?, ?)
            ON DUPLICATE KEY UPDATE post_id = ?
        `, [challengeId, postId, postId]);

        return { challengeId, postId, submitted: true };
    });
}

async function listEntries(challengeId, pageInput) {
    checkIds(challengeId);

    const page = validatePage(pageInput);
    if (!page) invalid();

    const [rows] = await pool.execute(`
        SELECT
            CAST(p.id AS CHAR) AS postId,
            p.title,
            u.username AS authorUsername,
            e.submitted_at AS submittedAt
        FROM writing_challenge_entries e
        JOIN writing_challenges c ON c.id = e.challenge_id
        JOIN literary_posts p ON p.id = e.post_id
        JOIN users u ON u.id = p.user_id
        WHERE e.challenge_id = ?
          AND c.status IN ('published','closed')
          AND p.status = 'published'
          AND p.visibility = 'public'
          AND u.status = 'active'
          AND u.email_verified_at IS NOT NULL
        ORDER BY e.submitted_at DESC, p.id DESC
        LIMIT 21 OFFSET ?
    `, [challengeId, (page - 1) * 20]);

    return {
        page,
        pageSize: 20,
        hasMore: rows.length > 20,
        entries: rows.slice(0, 20)
    };
}

async function listAdminChallenges(userId, pageInput) {
    const page = validatePage(pageInput);
    if (!page) invalid();

    return transaction(async connection => {
        await requireAdmin(connection, userId);

        const [rows] = await connection.execute(`
            SELECT
                CAST(id AS CHAR) AS challengeId,
                title,
                description,
                starts_at AS startsAt,
                ends_at AS endsAt,
                status
            FROM writing_challenges
            ORDER BY id DESC
            LIMIT 21 OFFSET ?
        `, [(page - 1) * 20]);

        return {
            page,
            pageSize: 20,
            hasMore: rows.length > 20,
            challenges: rows.slice(0, 20)
        };
    });
}

module.exports = {
    requireAdmin,
    setFeatured,
    removeFeatured,
    listFeatured,
    createChallenge,
    updateChallenge,
    setChallengeStatus,
    listChallenges,
    submitEntry,
    listEntries,
    listAdminChallenges
};
