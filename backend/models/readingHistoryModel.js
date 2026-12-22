
const pool = require("../config/db");

// Record a reading session
const createReadingHistory = async (userId, bookId, pagesRead, minutesRead, activityDate) => {
    const [result] = await pool.query(
        `INSERT INTO reading_history
            (user_id, book_id, pages_read, minutes_read, activity_date)
         VALUES (?, ?, ?, ?, ?)`,
        [userId, bookId, pagesRead, minutesRead, activityDate]
    );

    return result.insertId;
};

// Get all reading history for a user
const getReadingHistory = async (userId) => {
    const [rows] = await pool.query(
        `SELECT
            rh.id,
            rh.book_id,
            b.title,
            b.author,
            rh.pages_read,
            rh.minutes_read,
            rh.activity_date,
            rh.created_at
         FROM reading_history rh
         JOIN books b ON rh.book_id = b.id
         WHERE rh.user_id = ?
         ORDER BY rh.activity_date DESC, rh.created_at DESC`,
        [userId]
    );

    return rows;
};

// Get reading history for a particular book
const getReadingHistoryByBook = async (userId, bookId) => {
    const [rows] = await pool.query(
        `SELECT
            rh.id,
            rh.book_id,
            b.title,
            b.author,
            rh.pages_read,
            rh.minutes_read,
            rh.activity_date,
            rh.created_at
         FROM reading_history rh
         JOIN books b ON rh.book_id = b.id
         WHERE rh.user_id = ? AND rh.book_id = ?
         ORDER BY rh.activity_date DESC, rh.created_at DESC`,
        [userId, bookId]
    );

    return rows;
};

// Delete a reading history record
const deleteReadingHistory = async (userId, historyId) => {
    const [result] = await pool.query(
        `DELETE FROM reading_history
         WHERE user_id = ? AND id = ?`,
        [userId, historyId]
    );

    return result.affectedRows > 0;
};

module.exports = {
    createReadingHistory,
    getReadingHistory,
    getReadingHistoryByBook,
    deleteReadingHistory
};
