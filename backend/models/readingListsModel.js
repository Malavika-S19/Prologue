
const pool = require("../config/db");

// Get all reading lists belonging to a user
const getAllReadingLists = async (userId) => {
    const [rows] = await pool.query(
        `SELECT id, user_id, name, description, is_public,
                created_at, updated_at
         FROM reading_lists
         WHERE user_id = ?
         ORDER BY created_at DESC`,
        [userId]
    );

    return rows;
};

// Get one reading list belonging to a user
const getReadingListById = async (listId, userId) => {
    const [rows] = await pool.query(
        `SELECT id, user_id, name, description, is_public,
                created_at, updated_at
         FROM reading_lists
         WHERE id = ? AND user_id = ?`,
        [listId, userId]
    );

    return rows[0];
};

// Create a reading list
const createReadingList = async (userId, data) => {
    const [result] = await pool.query(
        `INSERT INTO reading_lists
            (user_id, name, description, is_public)
         VALUES (?, ?, ?, ?)`,
        [
            userId,
            data.name,
            data.description ?? null,
            data.is_public ?? 0
        ]
    );

    return getReadingListById(result.insertId, userId);
};

const updateReadingList = async (listId, userId, data) => {
    const [existingList] = await pool.query(
        `SELECT id FROM reading_lists
         WHERE id = ? AND user_id = ?`,
        [listId, userId]
    );

    if (existingList.length === 0) {
        return null;
    }

    await pool.query(
        `UPDATE reading_lists
         SET name = ?, description = ?, is_public = ?
         WHERE id = ? AND user_id = ?`,
        [
            data.name,
            data.description ?? null,
            data.is_public,
            listId,
            userId
        ]
    );

    return getReadingListById(listId, userId);
};

// Delete a reading list
const deleteReadingList = async (listId, userId) => {
    const [result] = await pool.query(
        `DELETE FROM reading_lists
         WHERE id = ? AND user_id = ?`,
        [listId, userId]
    );

    return result.affectedRows > 0;
};

// Get all books in a reading list
const getBooksInReadingList = async (listId, userId) => {
    const [rows] = await pool.query(
        `SELECT
            rli.id,
            rli.reading_list_id,
            rli.book_id,
            rli.reading_status,
            rli.added_at,
            rli.completed_at,
            b.title,
            b.author,
            b.cover_image_url
         FROM reading_list_items rli
         JOIN reading_lists rl ON rl.id = rli.reading_list_id
         JOIN books b ON b.id = rli.book_id
         WHERE rli.reading_list_id = ?
           AND rl.user_id = ?
         ORDER BY rli.added_at DESC`,
        [listId, userId]
    );

    return rows;
};

// Add a book to a reading list
const addBookToReadingList = async (listId, userId, bookId) => {
    const [result] = await pool.query(
        `INSERT INTO reading_list_items
            (reading_list_id, book_id, reading_status)
         SELECT ?, ?, 'want_to_read'
         FROM reading_lists
         WHERE id = ? AND user_id = ?`,
        [listId, bookId, listId, userId]
    );

    if (result.affectedRows === 0) {
        return null;
    }

    return getBooksInReadingList(listId, userId);
};

const updateBookInReadingList = async (listId, userId, bookId, status) => {
    const [existingItem] = await pool.query(
        `SELECT rli.id
         FROM reading_list_items rli
         JOIN reading_lists rl
            ON rl.id = rli.reading_list_id
         WHERE rli.reading_list_id = ?
           AND rli.book_id = ?
           AND rl.user_id = ?`,
        [listId, bookId, userId]
    );

    if (existingItem.length === 0) {
        return false;
    }

    await pool.query(
        `UPDATE reading_list_items rli
         JOIN reading_lists rl
            ON rl.id = rli.reading_list_id
         SET
            rli.reading_status = ?,
            rli.completed_at = CASE
                WHEN ? = 'completed' THEN CURRENT_TIMESTAMP
                ELSE NULL
            END
         WHERE rli.reading_list_id = ?
           AND rli.book_id = ?
           AND rl.user_id = ?`,
        [status, status, listId, bookId, userId]
    );

    return true;
};

// Remove a book from a reading list
const removeBookFromReadingList = async (listId, userId, bookId) => {
    const [result] = await pool.query(
        `DELETE rli
         FROM reading_list_items rli
         JOIN reading_lists rl
            ON rl.id = rli.reading_list_id
         WHERE rli.reading_list_id = ?
           AND rli.book_id = ?
           AND rl.user_id = ?`,
        [listId, bookId, userId]
    );

    return result.affectedRows > 0;
};

module.exports = {
    getAllReadingLists,
    getReadingListById,
    createReadingList,
    updateReadingList,
    deleteReadingList,
    getBooksInReadingList,
    addBookToReadingList,
    updateBookInReadingList,
    removeBookFromReadingList
};
