"use strict";

const pool = require("../config/db");

const {
    checkIds,
    fail
} = require("./storyBookmarkModel");

const PAGE_SIZE = 20;

const PUBLIC_ACCESS = `
    p.status = 'published'
    AND s.visibility = 'public'
    AND s.status = 'active'
    AND u.status = 'active'
    AND u.email_verified_at IS NOT NULL
`;

function checkPage(page) {
    if (
        !Number.isInteger(page) ||
        page < 1 ||
        page > 9999
    ) {
        fail("INVALID_PUBLICATION_INPUT");
    }
}

async function listPublicReadingStories(
    userId, completed = false, page = 1
) {
    checkIds(userId);
    checkPage(page);

    if (typeof completed !== "boolean") {
        fail("INVALID_PUBLICATION_INPUT");
    }

    const [rows] = await pool.execute(`
        WITH ranked_progress AS (
            SELECT
                rp.*,
                ROW_NUMBER() OVER (
                    PARTITION BY rp.publication_id
                    ORDER BY
                        rp.last_read_at DESC,
                        rp.updated_at DESC,
                        rp.id DESC
                ) AS rowNumber
            FROM story_publication_reading_progress rp
            WHERE rp.user_id = ?
        ),
        completion AS (
            SELECT
                rp.publication_id,
                MIN(rp.completed_at) AS completedAt
            FROM story_publication_reading_progress rp
            JOIN story_publication_chapters c
              ON c.publication_id = rp.publication_id
             AND c.id = rp.snapshot_id
            WHERE rp.user_id = ?
              AND rp.is_completed = TRUE
              AND c.is_ending = TRUE
            GROUP BY rp.publication_id
        )
        SELECT
            CAST(p.story_id AS CHAR) AS storyId,
            CAST(p.id AS CHAR) AS publicationId,
            p.version_number AS versionNumber,
            d.title,
            d.description,
            d.story_type AS storyType,
            d.language,
            d.story_length AS storyLength,
            u.username AS authorUsername,
            CAST(c.id AS CHAR) AS snapshotId,
            c.title AS chapterTitle,
            c.chapter_number AS chapterNumber,
            rp.reading_position AS readingPosition,
            rp.last_read_at AS lastReadAt,
            cp.completedAt
        FROM ranked_progress rp
        JOIN story_publications p
          ON p.id = rp.publication_id
        JOIN story_publication_details d
          ON d.publication_id = p.id
        JOIN ai_stories s
          ON s.id = p.story_id
        JOIN users u
          ON u.id = s.user_id
        JOIN story_publication_chapters c
          ON c.publication_id = rp.publication_id
         AND c.id = rp.snapshot_id
        LEFT JOIN completion cp
          ON cp.publication_id = p.id
        WHERE rp.rowNumber = 1
          AND ${PUBLIC_ACCESS}
          AND (
              (? = 1 AND cp.completedAt IS NOT NULL)
              OR
              (? = 0 AND cp.completedAt IS NULL)
          )
        ORDER BY rp.last_read_at DESC, rp.id DESC
        LIMIT ? OFFSET ?
    `, [
        userId,
        userId,
        completed,
        completed,
        PAGE_SIZE + 1,
        (page - 1) * PAGE_SIZE
    ]);

    return {
        page,
        pageSize: PAGE_SIZE,
        hasMore: rows.length > PAGE_SIZE,
        stories: rows.slice(0, PAGE_SIZE)
            .map(row => ({
                ...row,
                versionNumber: Number(row.versionNumber),
                chapterNumber: Number(row.chapterNumber),
                readingPosition: Number(row.readingPosition),
                storyCompleted: row.completedAt !== null,
                aiGenerated: true
            }))
    };
}

async function getPublicResumePosition(
    userId, publicationId
) {
    checkIds(userId, publicationId);

    const [rows] = await pool.execute(`
        SELECT
            CAST(p.story_id AS CHAR) AS storyId,
            CAST(p.id AS CHAR) AS publicationId,
            CAST(c.id AS CHAR) AS snapshotId,
            c.title AS chapterTitle,
            c.chapter_number AS chapterNumber,
            rp.reading_position AS readingPosition,
            rp.is_completed AS chapterCompleted,
            rp.completed_at AS completedAt,
            rp.last_read_at AS lastReadAt
        FROM story_publication_reading_progress rp
        JOIN story_publications p
          ON p.id = rp.publication_id
        JOIN ai_stories s
          ON s.id = p.story_id
        JOIN users u
          ON u.id = s.user_id
        JOIN story_publication_chapters c
          ON c.publication_id = rp.publication_id
         AND c.id = rp.snapshot_id
        WHERE rp.user_id = ?
          AND rp.publication_id = ?
          AND ${PUBLIC_ACCESS}
        ORDER BY
            rp.last_read_at DESC,
            rp.updated_at DESC,
            rp.id DESC
        LIMIT 1
    `, [userId, publicationId]);

    if (!rows.length) {
        return null;
    }

    return {
        ...rows[0],
        chapterNumber: Number(rows[0].chapterNumber),
        readingPosition: Number(rows[0].readingPosition),
        chapterCompleted:
            Number(rows[0].chapterCompleted) === 1
    };
}

async function listPublicReadingHistory(
    userId, page = 1
) {
    checkIds(userId);
    checkPage(page);

    const [rows] = await pool.execute(`
        SELECT
            CAST(h.id AS CHAR) AS sessionId,
            CAST(p.story_id AS CHAR) AS storyId,
            CAST(p.id AS CHAR) AS publicationId,
            CAST(c.id AS CHAR) AS snapshotId,
            d.title AS storyTitle,
            c.title AS chapterTitle,
            c.chapter_number AS chapterNumber,
            h.started_at AS startedAt,
            h.ended_at AS endedAt,
            h.start_position AS startPosition,
            h.end_position AS endPosition
        FROM story_publication_reading_history h
        JOIN story_publications p
          ON p.id = h.publication_id
        JOIN story_publication_details d
          ON d.publication_id = p.id
        JOIN ai_stories s
          ON s.id = p.story_id
        JOIN users u
          ON u.id = s.user_id
        JOIN story_publication_chapters c
          ON c.publication_id = h.publication_id
         AND c.id = h.snapshot_id
        WHERE h.user_id = ?
          AND ${PUBLIC_ACCESS}
        ORDER BY h.started_at DESC, h.id DESC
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
        history: rows.slice(0, PAGE_SIZE)
            .map(row => ({
                ...row,
                chapterNumber: Number(row.chapterNumber),
                startPosition: Number(row.startPosition),
                endPosition: row.endPosition === null
                    ? null
                    : Number(row.endPosition),
                sessionClosed: row.endedAt !== null
            }))
    };
}

module.exports = {
    listPublicReadingStories,
    getPublicResumePosition,
    listPublicReadingHistory
};
