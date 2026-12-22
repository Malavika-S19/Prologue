
const pool = require("../config/db");

// Get all available achievements
const getAllAchievements = async () => {
    const [rows] = await pool.query(
        `SELECT id, name, description, achievement_type,
                target_value, created_at
         FROM achievements
         ORDER BY id ASC`
    );

    return rows;
};

// Get achievements earned by a user
const getUserAchievements = async (userId) => {
    const [rows] = await pool.query(
        `SELECT
            ua.id,
            ua.achievement_id,
            a.name,
            a.description,
            a.achievement_type,
            a.target_value,
            ua.earned_at
         FROM user_achievements ua
         JOIN achievements a ON ua.achievement_id = a.id
         WHERE ua.user_id = ?
         ORDER BY ua.earned_at DESC`,
        [userId]
    );

    return rows;
};

// Get one achievement by ID
const getAchievementById = async (achievementId) => {
    const [rows] = await pool.query(
        `SELECT id, name, description, achievement_type,
                target_value, created_at
         FROM achievements
         WHERE id = ?`,
        [achievementId]
    );

    return rows[0] || null;
};

module.exports = {
    getAllAchievements,
    getUserAchievements,
    getAchievementById
};
