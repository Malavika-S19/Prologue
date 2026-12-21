"use strict";

const pool = require("../config/db");

const {
    checkIds,
    fail
} = require("./storyBookmarkModel");

const {
    validatePublicationFilters
} = require("../validators/storyPublicationValidator");

const PAGE_SIZE = 20;

async function ensureModerator(actorId) {
    checkIds(actorId);

    const [rows] = await pool.execute(`
        SELECT r.name AS role
        FROM users u
        JOIN roles r ON r.id = u.role_id
        WHERE u.id = ?
          AND u.status = 'active'
          AND u.email_verified_at IS NOT NULL
          AND r.name IN ('admin', 'moderator')
    `, [actorId]);

    if (!rows.length) {
        fail("PUBLICATION_MODERATION_FORBIDDEN");
    }

    return rows[0].role;
}

async function listModerationQueue(
    actorId, query = {}
) {
    await ensureModerator(actorId);

    const filters = validatePublicationFilters(query);

    if (!filters) {
        fail("INVALID_PUBLICATION_INPUT");
    }

    const status = filters.status || "pending_review";

    const [rows] = await pool.execute(`
        SELECT
            CAST(p.id AS CHAR) AS publicationId,
            CAST(p.story_id AS CHAR) AS storyId,
            p.version_number AS versionNumber,
            p.status,
            d.title,
            d.description,
            d.story_type AS storyType,
            d.language,
            d.story_length AS storyLength,
            u.username AS authorUsername,
            p.submitted_at AS submittedAt,
            p.reviewed_at AS reviewedAt,
            p.review_reason AS reviewReason
        FROM story_publications p
        JOIN story_publication_details d
          ON d.publication_id = p.id
        JOIN ai_stories s
          ON s.id = p.story_id
        JOIN users u
          ON u.id = s.user_id
        WHERE p.status = ?
          AND s.status = 'active'
        ORDER BY p.submitted_at ASC, p.id ASC
        LIMIT ? OFFSET ?
    `, [
        status,
        PAGE_SIZE + 1,
        (filters.page - 1) * PAGE_SIZE
    ]);

    return {
        page: filters.page,
        pageSize: PAGE_SIZE,
        hasMore: rows.length > PAGE_SIZE,
        publications: rows.slice(0, PAGE_SIZE)
            .map(row => ({
                ...row,
                versionNumber: Number(row.versionNumber)
            }))
    };
}

async function getModerationPublication(
    actorId, publicationId
) {
    checkIds(actorId, publicationId);

    await ensureModerator(actorId);

    const [rows] = await pool.execute(`
        SELECT
            CAST(p.id AS CHAR) AS publicationId,
            CAST(p.story_id AS CHAR) AS storyId,
            p.version_number AS versionNumber,
            p.status,
            p.submitted_at AS submittedAt,
            p.reviewed_at AS reviewedAt,
            p.published_at AS publishedAt,
            p.review_reason AS reviewReason,
            d.title,
            d.description,
            d.story_type AS storyType,
            d.language,
            d.story_length AS storyLength,
            d.allow_reader_branching AS allowReaderBranching,
            d.allow_contributions AS allowContributions,
            u.username AS authorUsername,
            CAST(c.id AS CHAR) AS rootSnapshotId
        FROM story_publications p
        JOIN story_publication_details d
          ON d.publication_id = p.id
        JOIN ai_stories s
          ON s.id = p.story_id
        JOIN users u
          ON u.id = s.user_id
        JOIN story_publication_chapters c
          ON c.publication_id = p.id
         AND c.parent_snapshot_id IS NULL
        WHERE p.id = ?
          AND s.status = 'active'
    `, [publicationId]);

    if (!rows.length) {
        fail("PUBLICATION_NOT_FOUND");
    }

    return {
        ...rows[0],
        versionNumber: Number(rows[0].versionNumber),
        allowReaderBranching:
            Number(rows[0].allowReaderBranching) === 1,
        allowContributions:
            Number(rows[0].allowContributions) === 1
    };
}

async function getModerationChapter(
    actorId, publicationId, snapshotId
) {
    checkIds(actorId, publicationId, snapshotId);

    await ensureModerator(actorId);

    const [rows] = await pool.execute(`
        SELECT
            CAST(c.id AS CHAR) AS snapshotId,
            CAST(c.publication_id AS CHAR) AS publicationId,
            CAST(c.parent_snapshot_id AS CHAR) AS parentSnapshotId,
            c.chapter_number AS chapterNumber,
            c.title,
            c.content,
            c.is_ending AS isEnding
        FROM story_publication_chapters c
        JOIN story_publications p
          ON p.id = c.publication_id
        JOIN ai_stories s
          ON s.id = p.story_id
        WHERE c.publication_id = ?
          AND c.id = ?
          AND s.status = 'active'
    `, [publicationId, snapshotId]);

    if (!rows.length) {
        fail("PUBLICATION_CHAPTER_NOT_FOUND");
    }

    const [choices] = await pool.execute(`
        SELECT
            CAST(id AS CHAR) AS choiceId,
            CAST(next_snapshot_id AS CHAR) AS nextSnapshotId,
            choice_type AS choiceType,
            choice_text AS choiceText,
            display_order AS displayOrder
        FROM story_publication_choices
        WHERE publication_id = ?
          AND chapter_snapshot_id = ?
        ORDER BY display_order ASC, id ASC
    `, [publicationId, snapshotId]);

    return {
        ...rows[0],
        chapterNumber: Number(rows[0].chapterNumber),
        isEnding: Number(rows[0].isEnding) === 1,
        choices
    };
}

async function listModerationHistory(
    actorId, publicationId, page = 1
) {
    checkIds(actorId, publicationId);

    await ensureModerator(actorId);

    if (
        !Number.isInteger(page) ||
        page < 1 ||
        page > 9999
    ) {
        fail("INVALID_PUBLICATION_INPUT");
    }

    const [publications] = await pool.execute(`
        SELECT id
        FROM story_publications
        WHERE id = ?
    `, [publicationId]);

    if (!publications.length) {
        fail("PUBLICATION_NOT_FOUND");
    }

    const [rows] = await pool.execute(`
        SELECT
            CAST(l.id AS CHAR) AS logId,
            CAST(l.publication_id AS CHAR) AS publicationId,
            l.actor_role AS actorRole,
            u.username AS actorUsername,
            l.action,
            l.reason,
            l.created_at AS createdAt
        FROM story_moderation_logs l
        LEFT JOIN users u
          ON u.id = l.actor_id
        WHERE l.publication_id = ?
        ORDER BY l.created_at DESC, l.id DESC
        LIMIT ? OFFSET ?
    `, [
        publicationId,
        PAGE_SIZE + 1,
        (page - 1) * PAGE_SIZE
    ]);

    return {
        publicationId,
        page,
        pageSize: PAGE_SIZE,
        hasMore: rows.length > PAGE_SIZE,
        logs: rows.slice(0, PAGE_SIZE)
    };
}

module.exports = {
    ensureModerator,
    listModerationQueue,
    getModerationPublication,
    getModerationChapter,
    listModerationHistory
};
