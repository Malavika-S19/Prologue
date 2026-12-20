const pool = require("../config/db");
const otpService = require("../services/otpService");

const PURPOSE = "account_reactivation";

function otpContext(user) {
    return JSON.stringify([
        String(user.id),
        user.password_hash,
        user.email,
        user.deactivation_marker
    ]);
}

async function getReactivationAccount(email) {
    const [rows] = await pool.execute(
        `SELECT users.id, users.email,
                users.password_hash
         FROM users
         INNER JOIN roles
             ON users.role_id = roles.id
         WHERE users.email = ?
         AND users.status = 'deactivated'
         AND users.deactivated_at IS NOT NULL
         AND users.email_verified_at IS NOT NULL
         AND roles.name = 'user'
         AND NOT EXISTS (
             SELECT 1
             FROM account_deletion_requests AS deletion
             WHERE deletion.user_id = users.id
             AND deletion.scheduled_at IS NOT NULL
             AND deletion.cancelled_at IS NULL
         )
         LIMIT 1`,
        [email]
    );

    return rows[0] || null;
}

async function lockEligibleUser(connection, userId) {
    const [rows] = await connection.execute(
        `SELECT users.id, users.email,
                users.password_hash,
                CAST(users.deactivated_at AS CHAR)
                    AS deactivation_marker
         FROM users
         INNER JOIN roles
             ON users.role_id = roles.id
         WHERE users.id = ?
         AND users.status = 'deactivated'
         AND users.deactivated_at IS NOT NULL
         AND users.email_verified_at IS NOT NULL
         AND roles.name = 'user'
         AND NOT EXISTS (
             SELECT 1
             FROM account_deletion_requests AS deletion
             WHERE deletion.user_id = users.id
             AND deletion.scheduled_at IS NOT NULL
             AND deletion.cancelled_at IS NULL
         )
         FOR UPDATE`,
        [userId]
    );

    return rows[0] || null;
}

async function createReactivation(userId, expectedPasswordHash, expectedEmail) {
    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        const user = await lockEligibleUser(
            connection, userId
        );

        if (!user ||
            user.password_hash !== expectedPasswordHash ||
            user.email !== expectedEmail) {
            await connection.rollback();
            return { status: "unavailable" };
        }

        const [recent] = await connection.execute(
            `SELECT id FROM account_reactivation_requests
             WHERE user_id = ?
             AND created_at >
                 CURRENT_TIMESTAMP - INTERVAL 60 SECOND
             LIMIT 1`,
            [userId]
        );

        if (recent.length) {
            await connection.rollback();
            return { status: "cooldown" };
        }

        await connection.execute(
            `UPDATE account_reactivation_requests
             SET invalidated_at = UTC_TIMESTAMP()
             WHERE user_id = ?
             AND verified_at IS NULL
             AND invalidated_at IS NULL`,
            [userId]
        );

        const otp = otpService.generateOTP();

        const hash = otpService.hashOTP(
            otp,
            otpContext(user),
            PURPOSE
        );

        await connection.execute(
            `INSERT INTO account_reactivation_requests
             (user_id, otp_hash, expires_at)
             VALUES (?, ?,
                     UTC_TIMESTAMP() + INTERVAL 5 MINUTE)`,
            [userId, hash]
        );

        await connection.commit();

        return {
            status: "success",
            email: user.email,
            otp
        };

    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
}

async function verifyReactivation(userId, expectedPasswordHash, otp, expectedEmail) {
    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        const user = await lockEligibleUser(
            connection, userId
        );

        if (!user ||
            user.password_hash !== expectedPasswordHash ||
            user.email !== expectedEmail) {
            await connection.rollback();
            return { status: "unavailable" };
        }

        const [rows] = await connection.execute(
            `SELECT id, otp_hash, attempts,
                    expires_at <= UTC_TIMESTAMP() AS expired
             FROM account_reactivation_requests
             WHERE user_id = ?
             AND verified_at IS NULL
             AND invalidated_at IS NULL
             ORDER BY id DESC LIMIT 1 FOR UPDATE`,
            [userId]
        );

        const record = rows[0];

        if (!record ||
            Number(record.expired) ||
            Number(record.attempts) >=
                otpService.OTP_MAX_ATTEMPTS) {
            await connection.rollback();
            return { status: "invalid_otp" };
        }

        const valid = otpService.verifyOTP(
            otp,
            record.otp_hash,
            otpContext(user),
            PURPOSE
        );

        if (!valid) {
            await connection.execute(
                `UPDATE account_reactivation_requests
                 SET attempts = attempts + 1
                 WHERE id = ?`,
                [record.id]
            );

            await connection.commit();
            return { status: "invalid_otp" };
        }

        await connection.execute(
            `UPDATE users
             SET status = 'active',
                 deactivated_at = NULL
             WHERE id = ?`,
            [userId]
        );

        await connection.execute(
            `UPDATE account_reactivation_requests
             SET verified_at = UTC_TIMESTAMP()
             WHERE id = ?`,
            [record.id]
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
            `UPDATE email_change_requests
             SET invalidated_at = UTC_TIMESTAMP()
             WHERE user_id = ?
             AND verified_at IS NULL
             AND invalidated_at IS NULL`,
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
            `UPDATE user_sessions
             SET revoked_at = UTC_TIMESTAMP()
             WHERE user_id = ?
             AND revoked_at IS NULL`,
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

        return { status: "success" };

    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
}

module.exports = {
    getReactivationAccount,
    createReactivation,
    verifyReactivation
};
