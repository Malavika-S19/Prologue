"use strict";

const pool = require("../config/db");

const {
    validateId,
    validatePosition
} = require("../validators/storyReadingValidator");

function fail(code) {
    throw Object.assign(new Error(code), { code });
}

function checkIds(...ids) {
    if (!ids.every(validateId)) {
        fail("INVALID_READING_INPUT");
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
        fail("READING_USER_INELIGIBLE");
    }
}

async function checkChapter(
    connection, userId, storyId, chapterId
) {
    const [rows] = await connection.execute(`
        SELECT c.id, c.is_ending
        FROM story_chapters c
        JOIN ai_stories s ON s.id = c.story_id
        WHERE c.id = ?
          AND s.id = ?
          AND s.user_id = ?
          AND s.status = 'active'
        FOR UPDATE
    `, [chapterId, storyId, userId]);

    if (!rows.length) {
        fail("READING_CHAPTER_NOT_FOUND");
    }

    return rows[0];
}

async function startReading({
    userId, storyId, chapterId
}) {
    checkIds(userId, storyId, chapterId);

    return transaction(async connection => {
        await lockUser(connection, userId);

        await checkChapter(
            connection, userId, storyId, chapterId
        );

        const [progress] = await connection.execute(`
            SELECT reading_position
            FROM story_reading_progress
            WHERE user_id = ?
              AND story_id = ?
              AND chapter_id = ?
            FOR UPDATE
        `, [userId, storyId, chapterId]);

        const position = progress.length
            ? Number(progress[0].reading_position)
            : 0;

        const [existing] = await connection.execute(`
            SELECT CAST(id AS CHAR) AS sessionId
            FROM story_reading_history
            WHERE user_id = ?
              AND story_id = ?
              AND chapter_id = ?
              AND ended_at IS NULL
            ORDER BY id DESC
            LIMIT 1
            FOR UPDATE
        `, [userId, storyId, chapterId]);

        if (existing.length) {
            await connection.execute(`
                UPDATE story_reading_progress
                SET last_read_at = UTC_TIMESTAMP(6)
                WHERE user_id = ?
                  AND story_id = ?
                  AND chapter_id = ?
            `, [userId, storyId, chapterId]);

            return {
                sessionId: existing[0].sessionId,
                storyId,
                chapterId,
                readingPosition: position,
                resumed: true
            };
        }

        await connection.execute(`
            INSERT INTO story_reading_progress
                (user_id, story_id, chapter_id,
                 reading_position, last_read_at)
            VALUES (?, ?, ?, 0, UTC_TIMESTAMP(6))
            ON DUPLICATE KEY UPDATE
                last_read_at = UTC_TIMESTAMP(6)
        `, [userId, storyId, chapterId]);

        const [result] = await connection.execute(`
            INSERT INTO story_reading_history
                (user_id, story_id, chapter_id,
                 started_at, start_position)
            VALUES (?, ?, ?, UTC_TIMESTAMP(), ?)
        `, [userId, storyId, chapterId, position]);

        return {
            sessionId: String(result.insertId),
            storyId,
            chapterId,
            readingPosition: position,
            resumed: false
        };
    });
}

async function saveReading({
    userId, sessionId, position, finish = false
}) {
    checkIds(userId, sessionId);

    if (
        !validatePosition(position) ||
        typeof finish !== "boolean"
    ) {
        fail("INVALID_READING_INPUT");
    }

    return transaction(async connection => {
        await lockUser(connection, userId);

        const [sessions] = await connection.execute(`
            SELECT
                CAST(story_id AS CHAR) AS storyId,
                CAST(chapter_id AS CHAR) AS chapterId,
                ended_at
            FROM story_reading_history
            WHERE id = ?
              AND user_id = ?
            FOR UPDATE
        `, [sessionId, userId]);

        if (!sessions.length) {
            fail("READING_SESSION_NOT_FOUND");
        }

        const session = sessions[0];

        if (session.ended_at !== null) {
            fail("READING_SESSION_CLOSED");
        }

        const { storyId, chapterId } = session;

        const chapter = await checkChapter(
            connection, userId, storyId, chapterId
        );

        const [rows] = await connection.execute(`
            SELECT reading_position,
                   is_completed,
                   completed_at
            FROM story_reading_progress
            WHERE user_id = ?
              AND story_id = ?
              AND chapter_id = ?
            FOR UPDATE
        `, [userId, storyId, chapterId]);

        if (!rows.length) {
            fail("READING_PROGRESS_NOT_FOUND");
        }

        const completed =
            Boolean(rows[0].is_completed) ||
            position === 100;

        const savedPosition = completed
            ? 100
            : position;

        await connection.execute(`
            UPDATE story_reading_progress
            SET reading_position = ?,
                is_completed = ?,
                completed_at = CASE
                    WHEN ? = 1 THEN
                        COALESCE(
                            completed_at,
                            UTC_TIMESTAMP()
                        )
                    ELSE NULL
                END,
                last_read_at = UTC_TIMESTAMP(6)
            WHERE user_id = ?
              AND story_id = ?
              AND chapter_id = ?
        `, [
            savedPosition,
            completed ? 1 : 0,
            completed ? 1 : 0,
            userId,
            storyId,
            chapterId
        ]);

        if (finish) {
            await connection.execute(`
                UPDATE story_reading_history
                SET ended_at = UTC_TIMESTAMP(),
                    end_position = ?
                WHERE id = ?
                  AND user_id = ?
                  AND ended_at IS NULL
            `, [position, sessionId, userId]);
        }

        return {
            sessionId,
            storyId,
            chapterId,
            readingPosition: savedPosition,
            chapterCompleted: completed,
            endingCompleted:
                completed && Boolean(chapter.is_ending),
            sessionClosed: finish
        };
    });
}

module.exports = {
    startReading,
    saveReading
};
