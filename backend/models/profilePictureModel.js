const pool = require("../config/db");

async function getProfilePicture(userId) {

    const [rows] = await pool.execute(
        `SELECT
            p.profile_picture_url,
            p.profile_picture_public_id
         FROM profiles p
         JOIN users u ON u.id = p.user_id
         WHERE p.user_id = CAST(? AS UNSIGNED)
         AND u.status = 'active'
         AND u.email_verified_at IS NOT NULL`,
        [userId]
    );

    return rows[0] || null;
}

async function replaceProfilePicture(
    userId,
    imageUrl,
    publicId
) {

    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        const [users] = await connection.execute(
            `SELECT id FROM users
             WHERE id = CAST(? AS UNSIGNED)
             AND status = 'active'
             AND email_verified_at IS NOT NULL
             FOR UPDATE`,
            [userId]
        );

        if (!users.length) {
            await connection.rollback();
            return null;
        }

        const [profiles] = await connection.execute(
            `SELECT
                profile_picture_url,
                profile_picture_public_id
             FROM profiles
             WHERE user_id = CAST(? AS UNSIGNED)
             FOR UPDATE`,
            [userId]
        );

        if (!profiles.length) {
            await connection.rollback();
            return null;
        }

        const previousPicture = profiles[0];

        await connection.execute(
            `UPDATE profiles
             SET profile_picture_url = ?,
                 profile_picture_public_id = ?
             WHERE user_id = CAST(? AS UNSIGNED)`,
            [
                imageUrl,
                publicId,
                userId
            ]
        );

        await connection.commit();

        return {
            previous_picture: previousPicture,
            profile_picture_url: imageUrl,
            profile_picture_public_id: publicId
        };

    } catch (error) {
        await connection.rollback();
        throw error;

    } finally {
        connection.release();
    }
}

async function removeProfilePicture(userId) {

    return replaceProfilePicture(
        userId,
        null,
        null
    );
}

module.exports = {
    getProfilePicture,
    replaceProfilePicture,
    removeProfilePicture
};
