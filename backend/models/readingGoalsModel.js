
const pool = require("../config/db");

// Get all goals for a user
const getAllGoals = async (userId) => {
    const [rows] = await pool.query(
        `SELECT * FROM reading_goals
         WHERE user_id = ?
         ORDER BY created_at DESC`,
        [userId]
    );

    return rows;
};

// Get one goal belonging to a user
const getGoalById = async (goalId, userId) => {
    const [rows] = await pool.query(
        `SELECT * FROM reading_goals
         WHERE id = ? AND user_id = ?`,
        [goalId, userId]
    );

    return rows[0] || null;
};

// Create a new goal
const createGoal = async (userId, data) => {
    const [result] = await pool.query(
        `INSERT INTO reading_goals
         (user_id, goal_type, target_value, start_date, end_date)
         VALUES (?, ?, ?, ?, ?)`,
        [
            userId,
            data.goal_type,
            data.target_value,
            data.start_date,
            data.end_date
        ]
    );

    return getGoalById(result.insertId, userId);
};

// Update a goal
const updateGoal = async (goalId, userId, data) => {
    // Check whether the goal exists and belongs to the user
    const existingGoal = await getGoalById(goalId, userId);

    if (!existingGoal) {
        return null;
    }

    // Update goal details without allowing manual achieved_value changes
    await pool.query(
        `UPDATE reading_goals
         SET goal_type = ?,
             target_value = ?,
             start_date = ?,
             end_date = ?,
             status = ?
         WHERE id = ? AND user_id = ?`,
        [
            data.goal_type,
            data.target_value,
            data.start_date,
            data.end_date,
            data.status,
            goalId,
            userId
        ]
    );

    return getGoalById(goalId, userId);
};

// Delete a goal
const deleteGoal = async (goalId, userId) => {
    const [result] = await pool.query(
        `DELETE FROM reading_goals
         WHERE id = ? AND user_id = ?`,
        [goalId, userId]
    );

    return result.affectedRows > 0;
};

module.exports = {
    getAllGoals,
    getGoalById,
    createGoal,
    updateGoal,
    deleteGoal
};
