const pool = require("../config/db");
const otpService = require("../services/otpService");

const createVerification = async (userId) => {
    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        const [users] = await connection.execute(
            "SELECT id, email_verified_at, status FROM users WHERE id = ? FOR UPDATE",
            [userId]
        );

        if (!users.length || users[0].status !== "active") {
            await connection.rollback();
            return { success: false, reason: "unavailable" };
        }

        if (users[0].email_verified_at) {
            await connection.rollback();
            return { success: false, reason: "already_verified" };
        }

        const [recent] = await connection.execute(
            `SELECT id FROM email_verifications
             WHERE user_id = ?
             AND created_at > CURRENT_TIMESTAMP - INTERVAL 60 SECOND
             LIMIT 1`,
            [userId]
        );

        if (recent.length) {
            await connection.rollback();
            return { success: false, reason: "cooldown" };
        }

        await connection.execute(
            `UPDATE email_verifications
             SET invalidated_at = UTC_TIMESTAMP()
             WHERE user_id = ?
             AND verified_at IS NULL
             AND invalidated_at IS NULL`,
            [userId]
        );

        const otp = otpService.generateOTP();

        const hash = otpService.hashOTP(
            otp, userId, "email_verification"
        );

        await connection.execute(
            `INSERT INTO email_verifications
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

const verifyEmail = async (userId, otp) => {
    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        const [users] = await connection.execute(
            "SELECT id, email_verified_at, status FROM users WHERE id = ? FOR UPDATE",
            [userId]
        );

        if (
            !users.length ||
            users[0].status !== "active" ||
            users[0].email_verified_at
        ) {
            await connection.rollback();
            return false;
        }

        const [rows] = await connection.execute(
            `SELECT id, otp_hash, attempts,
                    expires_at <= UTC_TIMESTAMP() AS expired
             FROM email_verifications
             WHERE user_id = ?
             AND verified_at IS NULL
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
            return false;
        }

        const valid = otpService.verifyOTP(
            otp, record.otp_hash, userId, "email_verification"
        );

        if (!valid) {
            await connection.execute(
                `UPDATE email_verifications
                 SET attempts = attempts + 1 WHERE id = ?`,
                [record.id]
            );

            await connection.commit();
            return false;
        }

        await connection.execute(
            `UPDATE email_verifications
             SET verified_at = UTC_TIMESTAMP()
             WHERE id = ?`,
            [record.id]
        );

        await connection.execute(
            `UPDATE users
             SET email_verified_at = UTC_TIMESTAMP()
             WHERE id = ?`,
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
    createVerification,
    verifyEmail
};
