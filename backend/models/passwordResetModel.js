const pool = require("../config/db");
const otpService = require("../services/otpService");

const {
    generateRandomToken,
    hashToken
} = require("../utils/tokenUtils");

const createPasswordReset = async (userId, expectedEmail) => {
    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        const [users] = await connection.execute(
            `SELECT id FROM users
             WHERE id = ? AND status = 'active'
             AND email_verified_at IS NOT NULL
             AND email = ?
             FOR UPDATE`,
            [userId, expectedEmail]
        );

        if (!users.length) {
            await connection.rollback();
            return { success: false };
        }

        const [recent] = await connection.execute(
            `SELECT id FROM password_reset_tokens
             WHERE user_id = ?
             AND created_at > CURRENT_TIMESTAMP - INTERVAL 60 SECOND
             LIMIT 1`,
            [userId]
        );

        if (recent.length) {
            await connection.rollback();
            return { success: false };
        }

        await connection.execute(
            `UPDATE password_reset_tokens
             SET invalidated_at = UTC_TIMESTAMP()
             WHERE user_id = ?
             AND used_at IS NULL
             AND invalidated_at IS NULL`,
            [userId]
        );

        const otp = otpService.generateOTP();

        const hash = otpService.hashOTP(
            otp, userId, "password_reset"
        );

        await connection.execute(
            `INSERT INTO password_reset_tokens
             (user_id, otp_hash, expires_at)
             VALUES (?, ?, UTC_TIMESTAMP() + INTERVAL 5 MINUTE)`,
            [userId, hash]
        );

        await connection.commit();

        return { success: true, otp };

    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
};

const verifyResetOTP = async (userId, otp, expectedEmail) => {
    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        const [users] = await connection.execute(
            `SELECT id FROM users
             WHERE id = ? AND status = 'active'
             AND email_verified_at IS NOT NULL
             AND email = ?
             FOR UPDATE`,
            [userId, expectedEmail]
        );

        if (!users.length) {
            await connection.rollback();
            return null;
        }

        const [rows] = await connection.execute(
            `SELECT id, otp_hash, attempts,
                    expires_at <= UTC_TIMESTAMP() AS expired
             FROM password_reset_tokens
             WHERE user_id = ?
             AND verified_at IS NULL
             AND used_at IS NULL
             AND invalidated_at IS NULL
             ORDER BY id DESC LIMIT 1 FOR UPDATE`,
            [userId]
        );

        const record = rows[0];

        if (
            !record ||
            Number(record.expired) ||
            record.attempts >= otpService.OTP_MAX_ATTEMPTS
        ) {
            await connection.rollback();
            return null;
        }

        const valid = otpService.verifyOTP(
            otp, record.otp_hash, userId, "password_reset"
        );

        if (!valid) {
            await connection.execute(
                `UPDATE password_reset_tokens
                 SET attempts = attempts + 1 WHERE id = ?`,
                [record.id]
            );

            await connection.commit();
            return null;
        }

        const resetToken = generateRandomToken();

        await connection.execute(
            `UPDATE password_reset_tokens
             SET verified_at = UTC_TIMESTAMP(),
                 reset_token_hash = ?,
                 reset_token_expires_at =
                     UTC_TIMESTAMP() + INTERVAL 10 MINUTE
             WHERE id = ?`,
            [hashToken(resetToken), record.id]
        );

        await connection.commit();

        return resetToken;

    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
};

const resetPassword = async (resetToken, passwordHash) => {
    if (
        typeof resetToken !== "string" ||
        !/^[a-f0-9]{64}$/.test(resetToken)
    ) {
        return false;
    }

    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        const tokenHash = hashToken(resetToken);

        const [matches] = await connection.execute(
            `SELECT user_id FROM password_reset_tokens
             WHERE reset_token_hash = ? LIMIT 1`,
            [tokenHash]
        );

        if (!matches.length) {
            await connection.rollback();
            return false;
        }

        const userId = matches[0].user_id;

        const [users] = await connection.execute(
            `SELECT id FROM users
             WHERE id = ? AND status = 'active'
             AND email_verified_at IS NOT NULL
             FOR UPDATE`,
            [userId]
        );

        if (!users.length) {
            await connection.rollback();
            return false;
        }

        const [rows] = await connection.execute(
            `SELECT id FROM password_reset_tokens
             WHERE reset_token_hash = ?
             AND user_id = ?
             AND verified_at IS NOT NULL
             AND used_at IS NULL
             AND invalidated_at IS NULL
             AND reset_token_expires_at > UTC_TIMESTAMP()
             LIMIT 1 FOR UPDATE`,
            [tokenHash, userId]
        );

        if (!rows.length) {
            await connection.rollback();
            return false;
        }

        await connection.execute(
            "UPDATE users SET password_hash = ? WHERE id = ?",
            [passwordHash, userId]
        );

        await connection.execute(
            `UPDATE password_reset_tokens
             SET used_at = UTC_TIMESTAMP()
             WHERE id = ?`,
            [rows[0].id]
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
             WHERE user_id = ? AND revoked_at IS NULL`,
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
};

module.exports = {
    createPasswordReset,
    verifyResetOTP,
    resetPassword
};
