const pool = require("../config/db");

const {
    generateRandomToken,
    hashToken
} = require("../utils/tokenUtils");

const createSession = async (userId, expectedPasswordHash, userAgent, expectedIdentifier) => {
    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        const [users] = await connection.execute(
            `SELECT id, password_hash, email, username FROM users
             WHERE id = CAST(? AS UNSIGNED) AND status = 'active'
             AND email_verified_at IS NOT NULL
             FOR UPDATE`,
            [userId]
        );

        if (
            !users.length ||
            users[0].password_hash !== expectedPasswordHash ||
            typeof expectedIdentifier !== "string" ||
            (expectedIdentifier.includes("@")
                ? users[0].email !== expectedIdentifier
                : users[0].username !== expectedIdentifier)
        ) {
            await connection.rollback();
            return null;
        }

        const sessionId = generateRandomToken();

        const safeAgent =
            typeof userAgent === "string"
                ? Array.from(userAgent).slice(0, 512).join("")
                : null;

        await connection.execute(
            `INSERT INTO user_sessions
             (
                id,
                user_id,
                expires_at,
                user_agent,
                last_active_at
             )
             VALUES (
                ?,
                ?,
                UTC_TIMESTAMP() + INTERVAL 24 HOUR,
                ?,
                UTC_TIMESTAMP()
             )`,
            [hashToken(sessionId), userId, safeAgent]
        );

        await connection.execute(
            `UPDATE users SET last_login_at = UTC_TIMESTAMP()
             WHERE id = CAST(? AS UNSIGNED)`,
            [userId]
        );

        await connection.commit();

        return sessionId;

    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
};

const findActiveSession = async (sessionId, userId) => {
    if (
        typeof sessionId !== "string" ||
        !/^[a-f0-9]{64}$/.test(sessionId)
    ) {
        return null;
    }

    const [rows] = await pool.execute(
        `SELECT users.id, users.full_name,
                users.username, users.email,
                users.email_verified_at,
                users.onboarding_completed,
                users.status, roles.name AS role
         FROM user_sessions
         INNER JOIN users
             ON user_sessions.user_id = users.id
         INNER JOIN roles
             ON users.role_id = roles.id
         WHERE user_sessions.id = ?
         AND users.id = CAST(? AS UNSIGNED)
         AND user_sessions.revoked_at IS NULL
         AND user_sessions.expires_at > UTC_TIMESTAMP()
         AND users.status = 'active'
         AND users.email_verified_at IS NOT NULL
         LIMIT 1`,
        [hashToken(sessionId), userId]
    );

    return rows[0] || null;
};

const revokeSession = async (sessionId, userId) => {
    await pool.execute(
        `UPDATE user_sessions
         SET revoked_at = UTC_TIMESTAMP()
         WHERE id = ? AND user_id = CAST(? AS UNSIGNED)
         AND revoked_at IS NULL`,
        [hashToken(sessionId), userId]
    );
};

const revokeAllSessions = async (userId) => {
    await pool.execute(
        `UPDATE user_sessions
         SET revoked_at = UTC_TIMESTAMP()
         WHERE user_id = CAST(? AS UNSIGNED) AND revoked_at IS NULL`,
        [userId]
    );
};

module.exports = {
    createSession,
    findActiveSession,
    revokeSession,
    revokeAllSessions
};
