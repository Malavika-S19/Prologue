const pool = require("../config/db");

const CLEANUP_INTERVAL = 60 * 60 * 1000;

let timer = null;
let running = false;

const cleanupExpiredAccounts = async () => {
    const [result] = await pool.execute(
        `DELETE FROM users
         WHERE email_verified_at IS NULL
         AND status = 'active'
         AND created_at <
             CURRENT_TIMESTAMP - INTERVAL 7 DAY
         AND role_id = (
             SELECT id FROM roles WHERE name = 'user'
         )
         AND NOT EXISTS (
             SELECT 1 FROM role_change_logs
             WHERE role_change_logs.user_id = users.id
             OR role_change_logs.changed_by = users.id
         )
         LIMIT 100`
    );

    return result.affectedRows;
};

const cleanupExpiredSessions = async () => {
    const [result] = await pool.execute(
        `DELETE FROM user_sessions
         WHERE expires_at <
             UTC_TIMESTAMP() - INTERVAL 7 DAY
         LIMIT 1000`
    );

    return result.affectedRows;
};

const cleanupExpiredOTPs = async () => {
    const [verification] = await pool.execute(
        `DELETE FROM email_verifications
         WHERE expires_at <
             UTC_TIMESTAMP() - INTERVAL 7 DAY
         LIMIT 1000`
    );

    const [recovery] = await pool.execute(
        `DELETE FROM password_reset_tokens
         WHERE expires_at <
             UTC_TIMESTAMP() - INTERVAL 7 DAY
         AND (
             reset_token_expires_at IS NULL
             OR reset_token_expires_at < UTC_TIMESTAMP()
         )
         LIMIT 1000`
    );

    return {
        verification: verification.affectedRows,
        recovery: recovery.affectedRows
    };
};

const runCleanup = async () => {
    if (process.env.ENABLE_ACCOUNT_CLEANUP !== "true") {
        return null;
    }

    if (running) {
        return null;
    }

    running = true;

    try {
        const accounts = await cleanupExpiredAccounts();
        const sessions = await cleanupExpiredSessions();
        const otps = await cleanupExpiredOTPs();

        const result = {
            accounts,
            sessions,
            verificationOTPs: otps.verification,
            recoveryOTPs: otps.recovery
        };

        console.log("Account cleanup completed:", result);

        return result;

    } catch (error) {
        console.error(
            "Account cleanup failed:",
            error.code || error.name
        );

        throw error;

    } finally {
        running = false;
    }
};

const startCleanup = () => {
    if (
        process.env.ENABLE_ACCOUNT_CLEANUP !== "true" ||
        timer
    ) {
        return;
    }

    const execute = () => {
        runCleanup().catch(() => {});
    };

    timer = setInterval(execute, CLEANUP_INTERVAL);
    timer.unref();

    console.log("Automatic account cleanup enabled.");
};

const stopCleanup = () => {
    if (timer) {
        clearInterval(timer);
        timer = null;
    }
};

module.exports = {
    runCleanup,
    startCleanup,
    stopCleanup
};
