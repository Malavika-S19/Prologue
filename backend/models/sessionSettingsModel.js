const pool = require("../config/db");
const { hashToken } = require("../utils/tokenUtils");

async function getActiveSessions(userId, currentSessionId) {

    const [rows] = await pool.execute(
        `SELECT
            id,
            user_agent,
            created_at,
            last_active_at,
            expires_at
         FROM user_sessions
         WHERE user_id = ?
         AND revoked_at IS NULL
         AND expires_at > UTC_TIMESTAMP()
         ORDER BY created_at DESC`,
        [userId]
    );

    const currentHash = hashToken(currentSessionId);

    return rows.map(row => ({
        session_id: row.id,
        user_agent: row.user_agent,
        created_at: row.created_at,
        last_active_at: row.last_active_at,
        expires_at: row.expires_at,
        is_current: row.id === currentHash
    }));
}

async function revokeSelectedSession(userId, sessionId) {

    const [result] = await pool.execute(
        `UPDATE user_sessions
         SET revoked_at = UTC_TIMESTAMP()
         WHERE id = ?
         AND user_id = ?
         AND revoked_at IS NULL
         AND expires_at > UTC_TIMESTAMP()`,
        [sessionId, userId]
    );

    return result.affectedRows > 0;
}

async function saveSessionMetadata(
    userId,
    sessionId,
    userAgent
) {

    const safeAgent =
        typeof userAgent === "string"
            ? userAgent.slice(0, 512)
            : null;

    await pool.execute(
        `UPDATE user_sessions
         SET user_agent = ?,
             last_active_at = UTC_TIMESTAMP()
         WHERE id = ?
         AND user_id = ?
         AND revoked_at IS NULL
         AND expires_at > UTC_TIMESTAMP()`,
        [safeAgent, hashToken(sessionId), userId]
    );
}

async function updateSessionActivity(userId, sessionId) {

    await pool.execute(
        `UPDATE user_sessions
         SET last_active_at = UTC_TIMESTAMP()
         WHERE id = ?
         AND user_id = ?
         AND revoked_at IS NULL
         AND expires_at > UTC_TIMESTAMP()
         AND (
             last_active_at IS NULL
             OR last_active_at <
                UTC_TIMESTAMP() - INTERVAL 5 MINUTE
         )`,
        [hashToken(sessionId), userId]
    );
}

module.exports = {
    getActiveSessions,
    revokeSelectedSession,
    saveSessionMetadata,
    updateSessionActivity
};
