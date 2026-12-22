const pool = require("../config/db");
const otpService = require("../services/otpService");

const PURPOSE = "account_deletion_cancellation";

function otpContext(user, schedule) {
    return JSON.stringify([
        String(user.id),
        user.email,
        user.password_hash,
        String(schedule.id)
    ]);
}

async function getCancellationAccount(email) {
    const [rows] = await pool.execute(
        `SELECT users.id, users.email, users.password_hash
         FROM users
         INNER JOIN roles ON users.role_id = roles.id
         WHERE users.email = ?
         AND users.status = 'deactivated'
         AND users.email_verified_at IS NOT NULL
         AND roles.name = 'user'
         AND EXISTS (
             SELECT 1
             FROM account_deletion_requests AS d
             WHERE d.user_id = users.id
             AND d.scheduled_at IS NOT NULL
             AND d.cancelled_at IS NULL
             AND (d.delete_after > UTC_TIMESTAMP() OR ? = 1)
         )
         LIMIT 1`,
        [email, process.env.ENABLE_PERMANENT_DELETION !== "true" ? 1 : 0]
    );

    return rows[0] || null;
}

async function lockEligibleAccount(connection, userId) {
    const [users] = await connection.execute(
        `SELECT users.id, users.email, users.password_hash
         FROM users
         INNER JOIN roles ON users.role_id = roles.id
         WHERE users.id = CAST(? AS UNSIGNED)
         AND users.status = 'deactivated'
         AND users.email_verified_at IS NOT NULL
         AND roles.name = 'user'
         FOR UPDATE`,
        [userId]
    );

    if (!users.length) return null;

    const [schedules] = await connection.execute(
        `SELECT id,
                delete_after > UTC_TIMESTAMP() AS can_cancel
         FROM account_deletion_requests
         WHERE user_id = CAST(? AS UNSIGNED)
         AND scheduled_at IS NOT NULL
         AND cancelled_at IS NULL
         ORDER BY id DESC
         LIMIT 2 FOR UPDATE`,
        [userId]
    );

    if (schedules.length !== 1 ||
        (Number(schedules[0].can_cancel) !== 1 && process.env.ENABLE_PERMANENT_DELETION === "true")) {
        return null;
    }

    return {
        user: users[0],
        schedule: schedules[0]
    };
}

async function createCancellationRequest(
    userId, expectedPasswordHash, expectedEmail
) {
    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        const account = await lockEligibleAccount(
            connection, userId
        );

        if (!account ||
            account.user.password_hash !== expectedPasswordHash ||
            account.user.email !== expectedEmail) {
            await connection.rollback();
            return { status: "unavailable" };
        }

        const { user, schedule } = account;

        const [recent] = await connection.execute(
            `SELECT id
             FROM account_deletion_cancellations
             WHERE deletion_request_id = CAST(? AS UNSIGNED)
             AND created_at >
                 CURRENT_TIMESTAMP - INTERVAL 60 SECOND
             LIMIT 1`,
            [schedule.id]
        );

        if (recent.length) {
            await connection.rollback();
            return { status: "cooldown" };
        }

        await connection.execute(
            `UPDATE account_deletion_cancellations
             SET invalidated_at = UTC_TIMESTAMP()
             WHERE deletion_request_id = CAST(? AS UNSIGNED)
             AND verified_at IS NULL
             AND invalidated_at IS NULL`,
            [schedule.id]
        );

        const otp = otpService.generateOTP();

        const hash = otpService.hashOTP(
            otp,
            otpContext(user, schedule),
            PURPOSE
        );

        await connection.execute(
            `INSERT INTO account_deletion_cancellations
             (deletion_request_id, otp_hash, expires_at)
             VALUES (?, ?, UTC_TIMESTAMP() + INTERVAL 5 MINUTE)`,
            [schedule.id, hash]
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

async function verifyCancellation(
    userId, expectedPasswordHash, expectedEmail, otp
) {
    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        const account = await lockEligibleAccount(
            connection, userId
        );

        if (!account ||
            account.user.password_hash !== expectedPasswordHash ||
            account.user.email !== expectedEmail) {
            await connection.rollback();
            return { status: "unavailable" };
        }

        const { user, schedule } = account;

        const [rows] = await connection.execute(
            `SELECT id, otp_hash, attempts,
                    expires_at <= UTC_TIMESTAMP() AS expired
             FROM account_deletion_cancellations
             WHERE deletion_request_id = CAST(? AS UNSIGNED)
             AND verified_at IS NULL
             AND invalidated_at IS NULL
             ORDER BY id DESC LIMIT 1 FOR UPDATE`,
            [schedule.id]
        );

        const record = rows[0];

        if (!record ||
            Number(record.expired) ||
            Number(record.attempts) >= otpService.OTP_MAX_ATTEMPTS) {
            await connection.rollback();
            return { status: "invalid_otp" };
        }

        const valid = otpService.verifyOTP(
            otp,
            record.otp_hash,
            otpContext(user, schedule),
            PURPOSE
        );

        if (!valid) {
            await connection.execute(
                `UPDATE account_deletion_cancellations
                 SET attempts = attempts + 1
                 WHERE id = CAST(? AS UNSIGNED)`,
                [record.id]
            );

            await connection.commit();
            return { status: "invalid_otp" };
        }

        const [cancelled] = await connection.execute(
            `UPDATE account_deletion_requests
             SET cancelled_at = UTC_TIMESTAMP()
             WHERE id = CAST(? AS UNSIGNED)
             AND cancelled_at IS NULL
             AND (delete_after > UTC_TIMESTAMP() OR ? = 1)`,
            [schedule.id, process.env.ENABLE_PERMANENT_DELETION !== "true" ? 1 : 0]
        );

        if (cancelled.affectedRows !== 1) {
            await connection.rollback();
            return { status: "unavailable" };
        }

        await connection.execute(
            `UPDATE users
             SET status = 'active',
                 deactivated_at = NULL
             WHERE id = CAST(? AS UNSIGNED)`,
            [userId]
        );

        await connection.execute(
            `UPDATE account_deletion_cancellations
             SET verified_at = UTC_TIMESTAMP()
             WHERE id = CAST(? AS UNSIGNED)`,
            [record.id]
        );

        await connection.execute(
            `UPDATE account_deletion_cancellations
             SET invalidated_at = UTC_TIMESTAMP()
             WHERE deletion_request_id = CAST(? AS UNSIGNED)
             AND verified_at IS NULL
             AND invalidated_at IS NULL`,
            [schedule.id]
        );

        const tables = [
            "account_deletion_requests",
            "account_reactivation_requests",
            "email_change_requests",
            "email_verifications"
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

        await connection.execute(
            `UPDATE password_reset_tokens
             SET invalidated_at = UTC_TIMESTAMP()
             WHERE user_id = CAST(? AS UNSIGNED)
             AND used_at IS NULL
             AND invalidated_at IS NULL`,
            [userId]
        );

        await connection.execute(
            `UPDATE user_sessions
             SET revoked_at = UTC_TIMESTAMP()
             WHERE user_id = CAST(? AS UNSIGNED)
             AND revoked_at IS NULL`,
            [userId]
        );

        await connection.commit();

        return {
            status: "success",
            login_required: true
        };

    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
}

module.exports = {
    getCancellationAccount,
    createCancellationRequest,
    verifyCancellation
};
