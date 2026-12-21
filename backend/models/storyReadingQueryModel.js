"use strict";

const pool = require("../config/db");

const {
    validateId
} = require("../validators/storyReadingValidator");

function checkInput(userId, page = 1) {
    if (
        !validateId(userId) ||
        !Number.isInteger(page) ||
        page < 1 ||
        page > 9999
    ) {
        throw Object.assign(
            new Error("INVALID_READING_INPUT"),
            { code: "INVALID_READING_INPUT" }
        );
    }
}

function paginate(rows, page, key) {
    return {
        page,
        pageSize: 20,
        hasMore: rows.length > 20,
        [key]: rows.slice(0, 20)
    };
}

async function listReadingStories(
    userId, completed = false, page = 1
) {
    checkInput(userId, page);

    if (typeof completed !== "boolean") {
        throw Object.assign(
            new Error("INVALID_READING_INPUT"),
            { code: "INVALID_READING_INPUT" }
        );
    }

    const [rows] = await pool.execute(`
        WITH ranked_progress AS (
            SELECT
                p.*,
                ROW_NUMBER() OVER (
                    PARTITION BY p.story_id
                    ORDER BY p.last_read_at DESC,
                             p.updated_at DESC,
                             p.id DESC
                ) AS row_num
            FROM story_reading_progress p
            WHERE p.user_id = ?
        ),
        completion AS (
            SELECT
                p.story_id,
                MIN(p.completed_at) AS completedAt
            FROM story_reading_progress p
            JOIN story_chapters c
              ON c.story_id = p.story_id
             AND c.id = p.chapter_id
            WHERE p.user_id = ?
              AND p.is_completed = 1
              AND c.is_ending = 1
            GROUP BY p.story_id
        )
        SELECT
            CAST(s.id AS CHAR) AS storyId,
            s.title,
            s.description,
            s.story_type AS storyType,
            s.language,
            s.story_length AS length,
            CAST(p.chapter_id AS CHAR) AS chapterId,
            c.title AS chapterTitle,
            c.chapter_number AS chapterNumber,
            p.reading_position AS readingPosition,
            p.last_read_at AS lastReadAt,
            completion.completedAt
        FROM ranked_progress p
        JOIN ai_stories s
          ON s.id = p.story_id
        JOIN story_chapters c
          ON c.story_id = p.story_id
         AND c.id = p.chapter_id
        LEFT JOIN completion
          ON completion.story_id = s.id
        WHERE p.row_num = 1
          AND s.user_id = ?
          AND s.status = 'active'
          AND (
              (? = 1 AND completion.completedAt IS NOT NULL)
              OR
              (? = 0 AND completion.completedAt IS NULL)
          )
        ORDER BY p.last_read_at DESC, p.id DESC
        LIMIT ? OFFSET ?
    `, [
        userId,
        userId,
        userId,
        completed ? 1 : 0,
        completed ? 1 : 0,
        21,
        (page - 1) * 20
    ]);

    return paginate(
        rows.map(row => ({
            ...row,
            readingPosition: Number(row.readingPosition),
            storyCompleted: row.completedAt !== null
        })),
        page,
        "stories"
    );
}

async function listReadingHistory(userId, page = 1) {
    checkInput(userId, page);

    const [rows] = await pool.execute(`
        SELECT
            CAST(h.id AS CHAR) AS sessionId,
            CAST(h.story_id AS CHAR) AS storyId,
            CAST(h.chapter_id AS CHAR) AS chapterId,
            s.title AS storyTitle,
            c.title AS chapterTitle,
            c.chapter_number AS chapterNumber,
            h.started_at AS startedAt,
            h.ended_at AS endedAt,
            h.start_position AS startPosition,
            h.end_position AS endPosition
        FROM story_reading_history h
        JOIN ai_stories s
          ON s.id = h.story_id
        JOIN story_chapters c
          ON c.story_id = h.story_id
         AND c.id = h.chapter_id
        WHERE h.user_id = ?
          AND s.user_id = ?
          AND s.status = 'active'
        ORDER BY h.started_at DESC, h.id DESC
        LIMIT ? OFFSET ?
    `, [userId, userId, 21, (page - 1) * 20]);

    return paginate(
        rows.map(row => ({
            ...row,
            startPosition: Number(row.startPosition),
            endPosition: row.endPosition === null
                ? null
                : Number(row.endPosition),
            sessionClosed: row.endedAt !== null
        })),
        page,
        "history"
    );
}

async function getResumePosition(userId, storyId) {
    checkInput(userId);

    if (!validateId(storyId)) {
        throw Object.assign(
            new Error("INVALID_READING_INPUT"),
            { code: "INVALID_READING_INPUT" }
        );
    }

    const [rows] = await pool.execute(`
        SELECT
            CAST(p.story_id AS CHAR) AS storyId,
            CAST(p.chapter_id AS CHAR) AS chapterId,
            c.title AS chapterTitle,
            c.chapter_number AS chapterNumber,
            p.reading_position AS readingPosition,
            p.is_completed AS chapterCompleted,
            p.completed_at AS completedAt,
            p.last_read_at AS lastReadAt
        FROM story_reading_progress p
        JOIN ai_stories s
          ON s.id = p.story_id
        JOIN story_chapters c
          ON c.story_id = p.story_id
         AND c.id = p.chapter_id
        WHERE p.user_id = ?
          AND p.story_id = ?
          AND s.user_id = ?
          AND s.status = 'active'
        ORDER BY p.last_read_at DESC,
                 p.updated_at DESC,
                 p.id DESC
        LIMIT 1
    `, [userId, storyId, userId]);

    if (!rows.length) {
        return null;
    }

    return {
        ...rows[0],
        readingPosition: Number(rows[0].readingPosition),
        chapterCompleted: Boolean(rows[0].chapterCompleted)
    };
}

module.exports = {
    listReadingStories,
    listReadingHistory,
    getResumePosition
};
