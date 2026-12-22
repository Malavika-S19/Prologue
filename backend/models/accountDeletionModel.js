const pool = require("../config/db");
const { hasPendingPayment } = require("./accountPaymentProtectionModel");
const otpService = require("../services/otpService");

const PURPOSE = "account_deletion";

function otpContext(user) {
    return JSON.stringify([
        String(user.id),
        user.email,
        user.password_hash
    ]);
}

async function lockEligibleUser(connection, userId) {
    const [rows] = await connection.execute(
        `SELECT users.id, users.email, users.password_hash
         FROM users
         INNER JOIN roles ON users.role_id = roles.id
         WHERE users.id = CAST(? AS UNSIGNED)
         AND users.status = 'active'
         AND users.email_verified_at IS NOT NULL
         AND roles.name = 'user'
         FOR UPDATE`,
        [userId]
    );

    return rows[0] || null;
}

async function hasScheduledDeletion(connection, userId) {
    const [rows] = await connection.execute(
        `SELECT id FROM account_deletion_requests
         WHERE user_id = CAST(? AS UNSIGNED)
         AND scheduled_at IS NOT NULL
         AND cancelled_at IS NULL
         LIMIT 1 FOR UPDATE`,
        [userId]
    );

    return rows.length > 0;
}

async function createDeletionRequest(
    userId, expectedPasswordHash, expectedEmail
) {
    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        const user = await lockEligibleUser(connection, userId);

        if (!user ||
            user.password_hash !== expectedPasswordHash ||
            user.email !== expectedEmail) {
            await connection.rollback();
            return { status: "unavailable" };
        }

        if (await hasPendingPayment(connection, userId)) {
            await connection.rollback();
            return { status: "payment_pending" };
        }

        if (await hasScheduledDeletion(connection, userId)) {
            await connection.rollback();
            return { status: "already_scheduled" };
        }

        const [recent] = await connection.execute(
            `SELECT id FROM account_deletion_requests
             WHERE user_id = CAST(? AS UNSIGNED)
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
            `UPDATE account_deletion_requests
             SET invalidated_at = UTC_TIMESTAMP()
             WHERE user_id = CAST(? AS UNSIGNED)
             AND verified_at IS NULL
             AND invalidated_at IS NULL`,
            [userId]
        );

        const otp = otpService.generateOTP();

        const hash = otpService.hashOTP(
            otp, otpContext(user), PURPOSE
        );

        await connection.execute(
            `INSERT INTO account_deletion_requests
             (user_id, otp_hash, expires_at)
             VALUES (?, ?, UTC_TIMESTAMP() + INTERVAL 5 MINUTE)`,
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

async function verifyDeletionRequest(
    userId, expectedPasswordHash, expectedEmail, otp
) {
    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        const user = await lockEligibleUser(connection, userId);

        if (!user ||
            user.password_hash !== expectedPasswordHash ||
            user.email !== expectedEmail) {
            await connection.rollback();
            return { status: "unavailable" };
        }

        if (await hasPendingPayment(connection, userId)) {
            await connection.rollback();
            return { status: "payment_pending" };
        }

        if (await hasScheduledDeletion(connection, userId)) {
            await connection.rollback();
            return { status: "already_scheduled" };
        }

        const [rows] = await connection.execute(
            `SELECT id, otp_hash, attempts,
                    expires_at <= UTC_TIMESTAMP() AS expired
             FROM account_deletion_requests
             WHERE user_id = CAST(? AS UNSIGNED)
             AND verified_at IS NULL
             AND invalidated_at IS NULL
             ORDER BY id DESC LIMIT 1 FOR UPDATE`,
            [userId]
        );

        const record = rows[0];

        if (!record ||
            Number(record.expired) ||
            Number(record.attempts) >= otpService.OTP_MAX_ATTEMPTS) {
            await connection.rollback();
            return { status: "invalid_otp" };
        }

        const valid = otpService.verifyOTP(
            otp, record.otp_hash, otpContext(user), PURPOSE
        );

        if (!valid) {
            await connection.execute(
                `UPDATE account_deletion_requests
                 SET attempts = attempts + 1
                 WHERE id = CAST(? AS UNSIGNED)`,
                [record.id]
            );

            await connection.commit();
            return { status: "invalid_otp" };
        }

        await connection.execute(
            `UPDATE account_deletion_requests
             SET verified_at = UTC_TIMESTAMP(),
                 scheduled_at = UTC_TIMESTAMP(),
                 delete_after = UTC_TIMESTAMP() + INTERVAL 7 DAY
             WHERE id = CAST(? AS UNSIGNED)`,
            [record.id]
        );

        await connection.execute(
            `UPDATE users
             SET status = 'deactivated',
                 deactivated_at = UTC_TIMESTAMP()
             WHERE id = CAST(? AS UNSIGNED)`,
            [userId]
        );

        await connection.execute(
            `UPDATE user_sessions
             SET revoked_at = UTC_TIMESTAMP()
             WHERE user_id = CAST(? AS UNSIGNED)
             AND revoked_at IS NULL`,
            [userId]
        );

        await connection.execute(
            `UPDATE password_reset_tokens
             SET invalidated_at = UTC_TIMESTAMP()
             WHERE user_id = CAST(? AS UNSIGNED)
             AND used_at IS NULL
             AND invalidated_at IS NULL`,
            [userId]
        );

        const tables = [
            "email_change_requests",
            "account_reactivation_requests",
            "email_verifications",
            "account_deletion_requests"
        ];

        for (const table of tables) {
            await connection.execute(
                `UPDATE ${table}
                 SET invalidated_at = UTC_TIMESTAMP()
                 WHERE user_id = CAST(? AS UNSIGNED)
                 AND verified_at IS NULL
                 AND invalidated_at IS NULL`,
                [userId]
            );
        }

        const [schedule] = await connection.execute(
            `SELECT DATE_FORMAT(
                delete_after, '%Y-%m-%dT%H:%i:%sZ'
             ) AS delete_after
             FROM account_deletion_requests
             WHERE id = CAST(? AS UNSIGNED)`,
            [record.id]
        );

        await connection.commit();

        return {
            status: "success",
            delete_after: schedule[0].delete_after
        };

    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
}

module.exports = {
    createDeletionRequest,
    verifyDeletionRequest
};
