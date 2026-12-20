const pool = require("../config/db");

async function findOwnProfile(userId) {
    const [rows] = await pool.execute(
        `SELECT u.id, u.full_name, u.username, u.email,
                u.onboarding_completed, u.username_changed_at,
                p.display_name, p.bio, p.profile_picture_url,
                p.website_url, p.is_public,
                p.show_reading_activity,
                p.show_writing_activity,
                p.show_interests
         FROM users u
         JOIN profiles p ON p.user_id = u.id
         WHERE u.id = ? AND u.status = 'active'
         AND u.email_verified_at IS NOT NULL`,
        [userId]
    );

    return rows[0] || null;
}

async function findPublicProfile(username) {
    const [rows] = await pool.execute(
        `SELECT u.id, u.username, p.display_name,
                p.bio, p.profile_picture_url,
                p.website_url, p.is_public,
                p.show_reading_activity,
                p.show_writing_activity,
                p.show_interests
         FROM users u
         JOIN profiles p ON p.user_id = u.id
         WHERE u.username = ?
         AND u.status = 'active'
         AND u.email_verified_at IS NOT NULL
         AND p.is_public = TRUE`,
        [username]
    );

    return rows[0] || null;
}

async function updateProfile(userId, data) {
    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        const [users] = await connection.execute(
            `SELECT id FROM users
             WHERE id = ? AND status = 'active'
             AND email_verified_at IS NOT NULL
             FOR UPDATE`,
            [userId]
        );

        if (!users.length) {
            await connection.rollback();
            return null;
        }

        if (data.full_name !== undefined) {
            await connection.execute(
                "UPDATE users SET full_name = ? WHERE id = ?",
                [data.full_name, userId]
            );
        }

        const allowedFields = [
            "display_name",
            "bio",
            "website_url"
        ];

        const fields = allowedFields.filter(
            field => data[field] !== undefined
        );

        if (fields.length) {
            const assignments = fields.map(
                field => `${field} = ?`
            ).join(", ");

            const values = fields.map(field => data[field]);

            await connection.execute(
                `UPDATE profiles SET ${assignments}
                 WHERE user_id = ?`,
                [...values, userId]
            );
        }

        await connection.commit();

    } catch (error) {
        await connection.rollback();
        throw error;

    } finally {
        connection.release();
    }

    return findOwnProfile(userId);
}

async function updatePrivacy(userId, data) {
    const allowedFields = [
        "is_public",
        "show_reading_activity",
        "show_writing_activity",
        "show_interests"
    ];

    const fields = allowedFields.filter(
        field => data[field] !== undefined
    );

    if (fields.length) {
        const assignments = fields.map(
            field => `p.${field} = ?`
        ).join(", ");

        const values = fields.map(field => data[field]);

        await pool.execute(
            `UPDATE profiles p
             JOIN users u ON u.id = p.user_id
             SET ${assignments}
             WHERE p.user_id = ?
             AND u.status = 'active'
             AND u.email_verified_at IS NOT NULL`,
            [...values, userId]
        );
    }

    return findOwnProfile(userId);
}

module.exports = {
    findOwnProfile,
    findPublicProfile,
    updateProfile,
    updatePrivacy
};
