
const pool = require("../config/db");

// Get all reading progress records for a user
const getAllReadingProgress = async (userId) => {
    const [rows] = await pool.query(
        `SELECT
            rp.id,
            rp.user_id,
            rp.book_id,
            b.title,
            b.author,
            b.page_count,
            rp.current_page,
            rp.progress_percent,
            rp.last_read_at,
            rp.created_at,
            rp.updated_at
         FROM reading_progress rp
         JOIN books b ON rp.book_id = b.id
         WHERE rp.user_id = ?
         ORDER BY rp.last_read_at DESC,rp.updated_at DESC`,
        [userId]
    );

    return rows;
};

// Get progress for one book
const getReadingProgressByBook = async (userId, bookId) => {
    const [rows] = await pool.query(
        `SELECT
            rp.*,
            b.title,
            b.author,
            b.page_count
         FROM reading_progress rp
         JOIN books b ON rp.book_id = b.id
         WHERE rp.user_id = ? AND rp.book_id = ?`,
        [userId, bookId]
    );

    return rows[0];
};

// Create or update reading progress

const saveReadingProgress = async (userId, bookId, currentPage, progressPercent) => {
    await pool.query(
        `INSERT INTO reading_progress
            (user_id, book_id, current_page, progress_percent, last_read_at)
         VALUES (?, ?, ?, ?, UTC_TIMESTAMP())
         AS new
         ON DUPLICATE KEY UPDATE
            current_page = new.current_page,
            progress_percent = new.progress_percent,
            last_read_at = UTC_TIMESTAMP()`,
        [userId, bookId, currentPage, progressPercent]
    );

    return getReadingProgressByBook(userId, bookId);
};

// Delete reading progress
const deleteReadingProgress = async (userId, bookId) => {
    const [result] = await pool.query(
        `DELETE FROM reading_progress
         WHERE user_id = ? AND book_id = ?`,
        [userId, bookId]
    );

    return result.affectedRows > 0;
};

module.exports = {
    getAllReadingProgress,
    getReadingProgressByBook,
    saveReadingProgress,
    deleteReadingProgress
};
