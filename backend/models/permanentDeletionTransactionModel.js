const pool = require("../config/db");
const mediaCleanup = require("./mediaCleanupModel");

const REVIEWED_TABLES = new Set([
    "account_deletion_cancellations",
    "account_deletion_requests",
    "account_reactivation_requests",
    "email_change_requests",
    "email_verifications",
    "password_reset_tokens",
    "profiles",
    "role_change_logs",
    "roles",
    "user_preferences",
    "user_sessions",
    "users",
    "media_cleanup_queue"
]);

async function permanentlyDeleteAccount(userId, requestId) {
    if (process.env.ENABLE_PERMANENT_DELETION !== "true") {
        return { status: "disabled" };
    }

    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        const [tables] = await connection.execute(
            `SELECT TABLE_NAME
             FROM information_schema.TABLES
             WHERE TABLE_SCHEMA = DATABASE()
             AND TABLE_TYPE = 'BASE TABLE'`
        );

        const names = tables.map(row => row.TABLE_NAME);

        if (
            names.length !== REVIEWED_TABLES.size ||
            names.some(name => !REVIEWED_TABLES.has(name))
        ) {
            await connection.rollback();
            return { status: "schema_review_required" };
        }

        const [users] = await connection.execute(
            `SELECT users.id
             FROM users
             INNER JOIN roles ON users.role_id = roles.id
             WHERE users.id = CAST(? AS UNSIGNED)
             AND users.status = 'deactivated'
             AND users.email_verified_at IS NOT NULL
             AND roles.name = 'user'
             FOR UPDATE`,
            [userId]
        );

        if (users.length !== 1) {
            await connection.rollback();
            return { status: "ineligible" };
        }

        const [requests] = await connection.execute(
            `SELECT id,
                    (
                        verified_at IS NOT NULL
                        AND invalidated_at IS NULL
                        AND delete_after <= UTC_TIMESTAMP()
                        AND delete_after >=
                            scheduled_at + INTERVAL 7 DAY
                    ) AS eligible
             FROM account_deletion_requests
             WHERE user_id = CAST(? AS UNSIGNED)
             AND scheduled_at IS NOT NULL
             AND cancelled_at IS NULL
             FOR UPDATE`,
            [userId]
        );

        if (
            requests.length !== 1 ||
            String(requests[0].id) !== String(requestId) ||
            Number(requests[0].eligible) !== 1
        ) {
            await connection.rollback();
            return { status: "ineligible" };
        }

        const [profiles] = await connection.execute(
            `SELECT profile_picture_public_id
             FROM profiles
             WHERE user_id = CAST(? AS UNSIGNED)
             FOR UPDATE`,
            [userId]
        );

        const publicId =
            profiles[0]?.profile_picture_public_id;

        if (publicId) {
            await mediaCleanup.enqueueImage(
                connection,
                publicId
            );
        }

        await connection.execute(
            `UPDATE role_change_logs
             SET reason = 'Redacted for account privacy'
             WHERE user_id = CAST(? AS UNSIGNED) OR changed_by = ?`,
            [userId, userId]
        );

        const [deleted] = await connection.execute(
            `DELETE FROM users
             WHERE id = CAST(? AS UNSIGNED)
             AND status = 'deactivated'`,
            [userId]
        );

        if (deleted.affectedRows !== 1) {
            await connection.rollback();
            return { status: "ineligible" };
        }

        await connection.commit();

        return { status: "deleted" };

    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
}

module.exports = {
    permanentlyDeleteAccount
};
