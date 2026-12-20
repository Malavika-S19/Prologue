const pool = require("../config/db");

async function getPreferences(userId) {
    const [rows] = await pool.execute(
        `SELECT interest
         FROM user_preferences
         WHERE user_id = ?
         ORDER BY interest`,
        [userId]
    );

    return rows.map(row => row.interest);
}

async function getOnboardingStatus(userId) {
    const [rows] = await pool.execute(
        `SELECT onboarding_completed
         FROM users
         WHERE id = ?
         AND status = 'active'
         AND email_verified_at IS NOT NULL`,
        [userId]
    );

    if (!rows.length) {
        return null;
    }

    return Boolean(rows[0].onboarding_completed);
}

async function savePreferences(
    userId,
    interests,
    completeOnboarding = false
) {
    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        const [users] = await connection.execute(
            `SELECT id, onboarding_completed
             FROM users
             WHERE id = ?
             AND status = 'active'
             AND email_verified_at IS NOT NULL
             FOR UPDATE`,
            [userId]
        );

        if (!users.length) {
            await connection.rollback();
            return null;
        }

        if (interests !== undefined) {
            await connection.execute(
                `DELETE FROM user_preferences
                 WHERE user_id = ?`,
                [userId]
            );

            for (const interest of interests) {
                await connection.execute(
                    `INSERT INTO user_preferences
                     (user_id, interest)
                     VALUES (?, ?)`,
                    [userId, interest]
                );
            }
        }

        if (completeOnboarding) {
            await connection.execute(
                `UPDATE users
                 SET onboarding_completed = TRUE
                 WHERE id = ?`,
                [userId]
            );
        }

        const [preferences] = await connection.execute(
            `SELECT interest FROM user_preferences
             WHERE user_id = ?
             ORDER BY interest`,
            [userId]
        );

        const result = {
            interests: preferences.map(row => row.interest),
            onboarding_completed:
                completeOnboarding ||
                Boolean(users[0].onboarding_completed)
        };

        await connection.commit();

        return result;

    } catch (error) {
        await connection.rollback();
        throw error;

    } finally {
        connection.release();
    }
}

module.exports = {
    getPreferences,
    getOnboardingStatus,
    savePreferences
};
