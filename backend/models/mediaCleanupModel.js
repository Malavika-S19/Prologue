const crypto = require("node:crypto");
const pool = require("../config/db");

const MAX_ATTEMPTS = 5;

async function enqueueImage(connection, publicId) {
    if (
        typeof publicId !== "string" ||
        !/^prologue\/(profile-pictures|gallery|community|story-covers|newspaper)\/[0-9a-f-]{36}$/.test(publicId)
    ) {
        throw new Error("Invalid media public ID.");
    }

    await connection.execute(
        `INSERT INTO media_cleanup_queue
            (public_id, resource_type, next_attempt_at)
         VALUES (?, 'image', UTC_TIMESTAMP())
         ON DUPLICATE KEY UPDATE id = id`,
        [publicId]
    );
}

async function claimNextImage() {
    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        await connection.execute(
            `UPDATE media_cleanup_queue
             SET status = 'failed',
                 locked_at = NULL,
                 lock_token = NULL,
                 last_error = 'Retry limit reached'
             WHERE status = 'processing'
             AND locked_at <= UTC_TIMESTAMP() - INTERVAL 10 MINUTE
             AND attempts >= ?`,
            [MAX_ATTEMPTS]
        );

        const [rows] = await connection.execute(
            `SELECT id, public_id, attempts
             FROM media_cleanup_queue
             WHERE attempts < ?
             AND (
                 (
                     status = 'pending'
                     AND next_attempt_at <= UTC_TIMESTAMP()
                 )
                 OR (
                     status = 'processing'
                     AND locked_at <=
                         UTC_TIMESTAMP() - INTERVAL 10 MINUTE
                 )
             )
             ORDER BY next_attempt_at ASC, id ASC
             LIMIT 1 FOR UPDATE SKIP LOCKED`,
            [MAX_ATTEMPTS]
        );

        if (!rows.length) {
            await connection.commit();
            return null;
        }

        const item = rows[0];
        const lockToken = crypto.randomBytes(32).toString("hex");

        await connection.execute(
            `UPDATE media_cleanup_queue
             SET status = 'processing',
                 attempts = attempts + 1,
                 locked_at = UTC_TIMESTAMP(),
                 lock_token = ?
             WHERE id = CAST(? AS UNSIGNED)`,
            [lockToken, item.id]
        );

        await connection.commit();

        return {
            id: item.id,
            public_id: item.public_id,
            attempts: Number(item.attempts) + 1,
            lock_token: lockToken
        };

    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
}

async function markCompleted(id, lockToken) {
    const [result] = await pool.execute(
        `UPDATE media_cleanup_queue
         SET status = 'completed',
             completed_at = UTC_TIMESTAMP(),
             locked_at = NULL,
             lock_token = NULL,
             last_error = NULL
         WHERE id = CAST(? AS UNSIGNED)
         AND status = 'processing'
         AND lock_token = ?`,
        [id, lockToken]
    );

    return result.affectedRows === 1;
}

async function markFailed(id, lockToken) {
    const [result] = await pool.execute(
        `UPDATE media_cleanup_queue
         SET status = CASE
                 WHEN attempts >= ? THEN 'failed'
                 ELSE 'pending'
             END,
             next_attempt_at =
                 UTC_TIMESTAMP() + INTERVAL 15 MINUTE,
             locked_at = NULL,
             lock_token = NULL,
             last_error = 'Media deletion failed'
         WHERE id = CAST(? AS UNSIGNED)
         AND status = 'processing'
         AND lock_token = ?`,
        [MAX_ATTEMPTS, id, lockToken]
    );

    return result.affectedRows === 1;
}

module.exports = {
    enqueueImage,
    claimNextImage,
    markCompleted,
    markFailed
};
