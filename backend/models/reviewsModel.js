
const pool = require("../config/db");

// Get approved reviews for a book
const getReviewsByBook = async (bookId) => {
    const [rows] = await pool.query(
        `SELECT id, user_id, book_id, rating, review_text,
                moderation_status, created_at, updated_at
         FROM book_reviews
         WHERE book_id = ?
         AND moderation_status = 'approved'
         ORDER BY created_at DESC`,
        [bookId]
    );

    return rows;
};

// Get one approved review
const getReviewById = async (id) => {
    const [rows] = await pool.query(
        `SELECT id, user_id, book_id, rating, review_text,
                moderation_status, created_at, updated_at
         FROM book_reviews
         WHERE id = ?
         AND moderation_status = 'approved'`,
        [id]
    );

    return rows[0];
};

// Create a review
const createReview = async (userId, bookId, rating, reviewText) => {
    const [result] = await pool.query(
        `INSERT INTO book_reviews
         (user_id, book_id, rating, review_text, moderation_status)
         VALUES (?, ?, ?, ?, 'pending')`,
        [userId, bookId, rating, reviewText]
    );

    return result.insertId;
};

// Update a review belonging to the user
const updateReview = async (id, userId, rating, reviewText) => {
    const [result] = await pool.query(
        `UPDATE book_reviews
         SET rating = ?,
             review_text = ?,
             moderation_status = 'pending'
         WHERE id = ? AND user_id = ?`,
        [rating, reviewText, id, userId]
    );

    return result.affectedRows;
};

// Delete a review belonging to the user
const deleteReview = async (id, userId) => {
    const [result] = await pool.query(
        `DELETE FROM book_reviews
         WHERE id = ? AND user_id = ?`,
        [id, userId]
    );

    return result.affectedRows;
};

module.exports = {
    getReviewsByBook,
    getReviewById,
    createReview,
    updateReview,
    deleteReview
};
