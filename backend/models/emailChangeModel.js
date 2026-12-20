const pool = require("../config/db");
const otpService = require("../services/otpService");

const PURPOSE = "email_change";

function otpContext(user, newEmail) {
    return JSON.stringify([
        String(user.id),
        user.password_hash,
        user.email,
        newEmail
    ]);
}

async function createEmailChange(
    userId,
    expectedPasswordHash,
    newEmail
) {
    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        const [users] = await connection.execute(
            `SELECT id, email, password_hash
             FROM users
             WHERE id = ?
             AND status = 'active'
             AND email_verified_at IS NOT NULL
             FOR UPDATE`,
            [userId]
        );

        const user = users[0];

        if (!user ||
            user.password_hash !== expectedPasswordHash) {
            await connection.rollback();
            return { status: "unavailable" };
        }

        if (user.email === newEmail) {
            await connection.rollback();
            return { status: "unchanged" };
        }

        const [existing] = await connection.execute(
            "SELECT id FROM users WHERE email = ? LIMIT 1",
            [newEmail]
        );

        if (existing.length) {
            await connection.rollback();
            return { status: "email_taken" };
        }

        const [recent] = await connection.execute(
            `SELECT id FROM email_change_requests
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
            `UPDATE email_change_requests
             SET invalidated_at = UTC_TIMESTAMP()
             WHERE user_id = ?
             AND verified_at IS NULL
             AND invalidated_at IS NULL`,
            [userId]
        );

        const otp = otpService.generateOTP();

        const hash = otpService.hashOTP(
            otp,
            otpContext(user, newEmail),
            PURPOSE
        );

        await connection.execute(
            `INSERT INTO email_change_requests
             (user_id, old_email, new_email,
              otp_hash, expires_at)
             VALUES (?, ?, ?, ?,
                     UTC_TIMESTAMP() + INTERVAL 5 MINUTE)`,
            [userId, user.email, newEmail, hash]
        );

        await connection.commit();

        return {
            status: "success",
            otp,
            new_email: newEmail
        };

    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
}

async function verifyEmailChange(
    userId,
    expectedPasswordHash,
    otp
) {
    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        const [users] = await connection.execute(
            `SELECT id, email, password_hash
             FROM users
             WHERE id = ?
             AND status = 'active'
             AND email_verified_at IS NOT NULL
             FOR UPDATE`,
            [userId]
        );

        const user = users[0];

        if (!user ||
            user.password_hash !== expectedPasswordHash) {
            await connection.rollback();
            return { status: "unavailable" };
        }

        const [rows] = await connection.execute(
            `SELECT id, old_email, new_email,
                    otp_hash, attempts,
                    expires_at <= UTC_TIMESTAMP() AS expired
             FROM email_change_requests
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
                otpService.OTP_MAX_ATTEMPTS ||
            record.old_email !== user.email) {
            await connection.rollback();
            return { status: "invalid_otp" };
        }

        const valid = otpService.verifyOTP(
            otp,
            record.otp_hash,
            otpContext(user, record.new_email),
            PURPOSE
        );

        if (!valid) {
            await connection.execute(
                `UPDATE email_change_requests
                 SET attempts = attempts + 1
                 WHERE id = ?`,
                [record.id]
            );

            await connection.commit();
            return { status: "invalid_otp" };
        }

        await connection.execute(
            `UPDATE users
             SET email = ?,
                 email_verified_at = UTC_TIMESTAMP()
             WHERE id = ?`,
            [record.new_email, userId]
        );

        await connection.execute(
            `UPDATE email_change_requests
             SET verified_at = UTC_TIMESTAMP()
             WHERE id = ?`,
            [record.id]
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
            `UPDATE email_verifications
             SET invalidated_at = UTC_TIMESTAMP()
             WHERE user_id = ?
             AND verified_at IS NULL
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

        return {
            status: "success",
            old_email: record.old_email,
            new_email: record.new_email
        };

    } catch (error) {
        await connection.rollback();

        if (error.code === "ER_DUP_ENTRY") {
            return { status: "email_taken" };
        }

        throw error;
    } finally {
        connection.release();
    }
}

module.exports = {
    createEmailChange,
    verifyEmailChange
};
