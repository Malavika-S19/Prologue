"use strict";

const {
    transaction,
    lockUser,
    checkIds,
    fail
} = require("./storyBookmarkModel");

const {
    validatePosition
} = require("../validators/storyReadingValidator");

async function checkPublicChapter(
    connection, publicationId, snapshotId
) {
    const [rows] = await connection.execute(`
        SELECT
            CAST(p.story_id AS CHAR) AS storyId,
            c.is_ending AS isEnding
        FROM story_publication_chapters c
        JOIN story_publications p
          ON p.id = c.publication_id
        JOIN ai_stories s
          ON s.id = p.story_id
        JOIN users u
          ON u.id = s.user_id
        WHERE c.publication_id = ?
          AND c.id = ?
          AND p.status = 'published'
          AND s.visibility = 'public'
          AND s.status = 'active'
          AND u.status = 'active'
          AND u.email_verified_at IS NOT NULL
        FOR UPDATE
    `, [publicationId, snapshotId]);

    if (!rows.length) {
        fail("PUBLICATION_CHAPTER_NOT_FOUND");
    }

    return rows[0];
}

async function startPublicReading({
    userId,
    publicationId,
    snapshotId
}) {
    checkIds(userId, publicationId, snapshotId);

    return transaction(async connection => {
        await lockUser(connection, userId);

        const chapter = await checkPublicChapter(
            connection,
            publicationId,
            snapshotId
        );

        const [progress] = await connection.execute(`
            SELECT reading_position AS readingPosition
            FROM story_publication_reading_progress
            WHERE user_id = ?
              AND publication_id = ?
              AND snapshot_id = ?
            FOR UPDATE
        `, [
            userId,
            publicationId,
            snapshotId
        ]);

        const position = progress.length
            ? Number(progress[0].readingPosition)
            : 0;

        const [sessions] = await connection.execute(`
            SELECT CAST(id AS CHAR) AS sessionId
            FROM story_publication_reading_history
            WHERE user_id = ?
              AND publication_id = ?
              AND snapshot_id = ?
              AND ended_at IS NULL
            ORDER BY id DESC
            LIMIT 1
            FOR UPDATE
        `, [
            userId,
            publicationId,
            snapshotId
        ]);

        await connection.execute(`
            INSERT INTO story_publication_reading_progress (
                user_id,
                publication_id,
                snapshot_id,
                reading_position,
                last_read_at
            )
            VALUES (?, ?, ?, 0, UTC_TIMESTAMP(6))
            ON DUPLICATE KEY UPDATE
                last_read_at = UTC_TIMESTAMP(6)
        `, [
            userId,
            publicationId,
            snapshotId
        ]);

        if (sessions.length) {
            return {
                sessionId: sessions[0].sessionId,
                storyId: chapter.storyId,
                publicationId,
                snapshotId,
                readingPosition: position,
                resumed: true
            };
        }

        const [result] = await connection.execute(`
            INSERT INTO story_publication_reading_history (
                user_id,
                publication_id,
                snapshot_id,
                started_at,
                start_position
            )
            VALUES (?, ?, ?, UTC_TIMESTAMP(), ?)
        `, [
            userId,
            publicationId,
            snapshotId,
            position
        ]);

        return {
            sessionId: String(result.insertId),
            storyId: chapter.storyId,
            publicationId,
            snapshotId,
            readingPosition: position,
            resumed: false
        };
    });
}

async function savePublicReading({
    userId,
    sessionId,
    position,
    finish = false
}) {
    checkIds(userId, sessionId);

    if (
        !validatePosition(position) ||
        typeof finish !== "boolean"
    ) {
        fail("INVALID_PUBLICATION_INPUT");
    }

    return transaction(async connection => {
        await lockUser(connection, userId);

        const [sessions] = await connection.execute(`
            SELECT
                CAST(publication_id AS CHAR) AS publicationId,
                CAST(snapshot_id AS CHAR) AS snapshotId,
                ended_at AS endedAt
            FROM story_publication_reading_history
            WHERE id = ?
              AND user_id = ?
            FOR UPDATE
        `, [sessionId, userId]);

        if (!sessions.length) {
            fail("PUBLIC_READING_SESSION_NOT_FOUND");
        }

        const session = sessions[0];

        if (session.endedAt !== null) {
            fail("PUBLIC_READING_SESSION_CLOSED");
        }

        const {
            publicationId,
            snapshotId
        } = session;

        const chapter = await checkPublicChapter(
            connection,
            publicationId,
            snapshotId
        );

        const [progress] = await connection.execute(`
            SELECT is_completed AS isCompleted
            FROM story_publication_reading_progress
            WHERE user_id = ?
              AND publication_id = ?
              AND snapshot_id = ?
            FOR UPDATE
        `, [
            userId,
            publicationId,
            snapshotId
        ]);

        if (!progress.length) {
            fail("PUBLIC_READING_PROGRESS_NOT_FOUND");
        }

        const completed =
            Number(progress[0].isCompleted) === 1 ||
            position === 100;

        const savedPosition = completed
            ? 100
            : position;

        await connection.execute(`
            UPDATE story_publication_reading_progress
            SET reading_position = ?,
                is_completed = ?,
                completed_at = CASE
                    WHEN ? = 1 THEN COALESCE(
                        completed_at,
                        UTC_TIMESTAMP()
                    )
                    ELSE NULL
                END,
                last_read_at = UTC_TIMESTAMP(6)
            WHERE user_id = ?
              AND publication_id = ?
              AND snapshot_id = ?
        `, [
            savedPosition,
            completed,
            completed,
            userId,
            publicationId,
            snapshotId
        ]);

        if (finish) {
            await connection.execute(`
                UPDATE story_publication_reading_history
                SET ended_at = UTC_TIMESTAMP(),
                    end_position = ?
                WHERE id = ?
                  AND user_id = ?
                  AND ended_at IS NULL
            `, [
                position,
                sessionId,
                userId
            ]);
        }

        return {
            sessionId,
            storyId: chapter.storyId,
            publicationId,
            snapshotId,
            readingPosition: savedPosition,
            chapterCompleted: completed,
            endingCompleted:
                completed &&
                Number(chapter.isEnding) === 1,
            sessionClosed: finish
        };
    });
}

module.exports = {
    checkPublicChapter,
    startPublicReading,
    savePublicReading
};
