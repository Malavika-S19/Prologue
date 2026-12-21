const db = require("../config/db");

// Get all active books
const getAllBooks = async () => {
    const [rows] = await db.execute(`
        SELECT
            b.*,
            c.name AS category_name
        FROM books b
        LEFT JOIN categories c ON b.category_id = c.id
        WHERE b.is_active = 1
        ORDER BY b.created_at DESC
    `);

    return rows;
};

// Get a single book by ID
const getBookById = async (id) => {
    const [rows] = await db.execute(
        `SELECT
            b.*,
            c.name AS category_name
         FROM books b
         LEFT JOIN categories c ON b.category_id = c.id
         WHERE b.id = ? AND b.is_active = 1`,
        [id]
    );

    return rows[0] || null;
};

// Search books by title, author or ISBN
const searchBooks = async (searchTerm) => {
    const term = `%${searchTerm}%`;

    const [rows] = await db.execute(
        `SELECT *
         FROM books
         WHERE is_active = 1
         AND (
             title LIKE ?
             OR author LIKE ?
             OR isbn LIKE ?
         )
         ORDER BY title ASC`,
        [term, term, term]
    );

    return rows;
};

// Add a new book
const createBook = async (book) => {
    const {
        category_id,
        title,
        author,
        isbn,
        description,
        publisher,
        publication_date,
        cover_image_url,
        page_count
    } = book;

    const [result] = await db.execute(
        `INSERT INTO books (
            category_id,
            title,
            author,
            isbn,
            description,
            publisher,
            publication_date,
            cover_image_url,
            page_count
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            category_id || null,
            title,
            author,
            isbn || null,
            description || null,
            publisher || null,
            publication_date || null,
            cover_image_url || null,
            page_count || null
        ]
    );

    return result.insertId;
};

// Update book details
const updateBook = async (id, book) => {
    const {
        category_id,
        title,
        author,
        isbn,
        description,
        publisher,
        publication_date,
        cover_image_url,
        page_count
    } = book;

    const [result] = await db.execute(
        `UPDATE books
         SET category_id = ?,
             title = ?,
             author = ?,
             isbn = ?,
             description = ?,
             publisher = ?,
             publication_date = ?,
             cover_image_url = ?,
             page_count = ?
         WHERE id = ? AND is_active = 1`,
        [
            category_id || null,
            title,
            author,
            isbn || null,
            description || null,
            publisher || null,
            publication_date || null,
            cover_image_url || null,
            page_count || null,
            id
        ]
    );

    return result.affectedRows;
};

// Deactivate a book without deleting its record
const deactivateBook = async (id) => {
    const [result] = await db.execute(
        `UPDATE books
         SET is_active = 0
         WHERE id = ?`,
        [id]
    );

    return result.affectedRows;
};

module.exports = {
    getAllBooks,
    getBookById,
    searchBooks,
    createBook,
    updateBook,
    deactivateBook
};