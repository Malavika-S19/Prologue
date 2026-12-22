const pool = require("../config/db");
const { hasPendingPayment } = require("./accountPaymentProtectionModel");

async function getAccount(userId) {

    const [rows] = await pool.execute(
        `SELECT id, username, email, password_hash,
                username_changed_at, status
         FROM users
         WHERE id = ?
         AND status = 'active'
         AND email_verified_at IS NOT NULL`,
        [userId]
    );

    return rows[0] || null;
}

async function changeUsername(userId, username) {

    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        const [rows] = await connection.execute(
            `SELECT username,
                    username_changed_at,
                    CASE
                        WHEN username_changed_at IS NULL
                        OR username_changed_at <=
                           UTC_TIMESTAMP() - INTERVAL 30 DAY
                        THEN 1 ELSE 0
                    END AS can_change
             FROM users
             WHERE id = ?
             AND status = 'active'
             AND email_verified_at IS NOT NULL
             FOR UPDATE`,
            [userId]
        );

        if (!rows.length) {
            await connection.rollback();
            return { status: "not_found" };
        }

        const user = rows[0];

        if (user.username === username) {
            await connection.rollback();
            return { status: "unchanged", username };
        }

        if (Number(user.can_change) !== 1) {
            await connection.rollback();
            return { status: "cooldown" };
        }

        await connection.execute(
            `UPDATE users
             SET username = ?,
                 username_changed_at = UTC_TIMESTAMP()
             WHERE id = ?`,
            [username, userId]
        );

        await connection.commit();

        return {
            status: "success",
            username
        };

    } catch (error) {

        await connection.rollback();

        if (error.code === "ER_DUP_ENTRY") {
            return { status: "username_taken" };
        }

        throw error;

    } finally {
        connection.release();
    }
}

async function changePassword(
    userId,
    expectedPasswordHash,
    newPasswordHash
) {

    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        const [rows] = await connection.execute(
            `SELECT password_hash FROM users
             WHERE id = ?
             AND status = 'active'
             AND email_verified_at IS NOT NULL
             FOR UPDATE`,
            [userId]
        );

        if (
            !rows.length ||
            rows[0].password_hash !== expectedPasswordHash
        ) {
            await connection.rollback();
            return false;
        }

        await connection.execute(
            `UPDATE users
             SET password_hash = ?
             WHERE id = ?`,
            [newPasswordHash, userId]
        );

        await connection.execute(
            `UPDATE user_sessions
             SET revoked_at = UTC_TIMESTAMP()
             WHERE user_id = ?
             AND revoked_at IS NULL`,
            [userId]
        );

        await connection.execute(
            `UPDATE password_reset_tokens
             SET invalidated_at = UTC_TIMESTAMP()
             WHERE user_id = ?
             AND used_at IS NULL
             AND invalidated_at IS NULL`,
            [userId]
        );

        await connection.execute(
            `UPDATE email_change_requests
             SET invalidated_at = UTC_TIMESTAMP()
             WHERE user_id = ?
             AND verified_at IS NULL
             AND invalidated_at IS NULL`,
            [userId]
        );

        await connection.execute(
            `UPDATE account_reactivation_requests
             SET invalidated_at = UTC_TIMESTAMP()
             WHERE user_id = ?
             AND verified_at IS NULL
             AND invalidated_at IS NULL`,
            [userId]
        );

        await connection.execute(
            `UPDATE account_deletion_requests
             SET invalidated_at = UTC_TIMESTAMP()
             WHERE user_id = ?
             AND verified_at IS NULL
             AND scheduled_at IS NULL
             AND invalidated_at IS NULL`,
            [userId]
        );

        await connection.commit();

        return true;

    } catch (error) {
        await connection.rollback();
        throw error;

    } finally {
        connection.release();
    }
}

async function deactivateAccount(
    userId,
    expectedPasswordHash
) {

    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        const [rows] = await connection.execute(
            `SELECT users.password_hash
             FROM users
             INNER JOIN roles
                 ON users.role_id = roles.id
             WHERE users.id = ?
             AND users.status = 'active'
             AND users.email_verified_at IS NOT NULL
             AND roles.name = 'user'
             FOR UPDATE`,
            [userId]
        );

        if (
            !rows.length ||
            rows[0].password_hash !== expectedPasswordHash
        ) {
            await connection.rollback();
            return false;
        }

        if (await hasPendingPayment(connection, userId)) {
            await connection.rollback();
            return false;
        }

        await connection.execute(
            `UPDATE users
             SET status = 'deactivated',
                 deactivated_at = UTC_TIMESTAMP()
             WHERE id = ?`,
            [userId]
        );

        await connection.execute(
            `UPDATE user_sessions
             SET revoked_at = UTC_TIMESTAMP()
             WHERE user_id = ?
             AND revoked_at IS NULL`,
            [userId]
        );

        await connection.execute(
            `UPDATE password_reset_tokens
             SET invalidated_at = UTC_TIMESTAMP()
             WHERE user_id = ?
             AND used_at IS NULL
             AND invalidated_at IS NULL`,
            [userId]
        );

        await connection.execute(
            `UPDATE email_change_requests
             SET invalidated_at = UTC_TIMESTAMP()
             WHERE user_id = ?
             AND verified_at IS NULL
             AND invalidated_at IS NULL`,
            [userId]
        );

        await connection.execute(
            `UPDATE account_reactivation_requests
             SET invalidated_at = UTC_TIMESTAMP()
             WHERE user_id = ?
             AND verified_at IS NULL
             AND invalidated_at IS NULL`,
            [userId]
        );

        await connection.execute(
            `UPDATE account_deletion_requests
             SET invalidated_at = UTC_TIMESTAMP()
             WHERE user_id = ?
             AND verified_at IS NULL
             AND scheduled_at IS NULL
             AND invalidated_at IS NULL`,
            [userId]
        );

        await connection.commit();

        return true;

    } catch (error) {
        await connection.rollback();
        throw error;

    } finally {
        connection.release();
    }
}

module.exports = {
    getAccount,
    changeUsername,
    changePassword,
    deactivateAccount
};
