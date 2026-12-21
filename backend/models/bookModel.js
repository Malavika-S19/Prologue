
const db = require("../config/db");

// Allowed sorting options (prevents unsafe SQL input)
const SORT_OPTIONS = {
    newest: "b.created_at DESC",
    oldest: "b.created_at ASC",
    title_asc: "b.title ASC",
    title_desc: "b.title DESC",
    author_asc: "b.author ASC"
};

// Get all active books with optional search, category and sorting filters
const getAllBooks = async (filters = {}) => {
    const {
        searchTerm,
        categoryId,
        sortBy = "newest"
    } = filters;

    let query = `
        SELECT
            b.*,
            c.name AS category_name
        FROM books b
        LEFT JOIN categories c ON b.category_id = c.id
        WHERE b.is_active = 1
    `;

    const params = [];

    // Search by title, author or ISBN
    if (searchTerm && searchTerm.trim()) {
        query += `
            AND (
                b.title LIKE ?
                OR b.author LIKE ?
                OR b.isbn LIKE ?
            )
        `;

        const term = `%${searchTerm.trim()}%`;
        params.push(term, term, term);
    }

    // Filter by category
    if (categoryId !== undefined && categoryId !== null) {
        query += ` AND b.category_id = ?`;
        params.push(categoryId);
    }

    // Apply a safe sorting option
    const orderBy = SORT_OPTIONS[sortBy] || SORT_OPTIONS.newest;
    query += ` ORDER BY ${orderBy}`;

    const [rows] = await db.execute(query, params);

    return rows;
};

// Get a single active book by ID
const getBookById = async (id) => {
    const [rows] = await db.execute(
        `
        SELECT
            b.*,
            c.name AS category_name
        FROM books b
        LEFT JOIN categories c ON b.category_id = c.id
        WHERE b.id = ? AND b.is_active = 1
        `,
        [id]
    );

    return rows[0] || null;
};

// Search books by title, author or ISBN
const searchBooks = async (searchTerm) => {
    if (!searchTerm || !searchTerm.trim()) {
        return [];
    }

    return getAllBooks({
        searchTerm,
        sortBy: "title_asc"
    });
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
        `
        INSERT INTO books (
            category_id,
            title,
            author,
            isbn,
            description,
            publisher,
            publication_date,
            cover_image_url,
            page_count
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `,
        [
            category_id ?? null,
            title,
            author,
            isbn ?? null,
            description ?? null,
            publisher ?? null,
            publication_date ?? null,
            cover_image_url ?? null,
            page_count ?? null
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
        `
        UPDATE books
        SET
            category_id = ?,
            title = ?,
            author = ?,
            isbn = ?,
            description = ?,
            publisher = ?,
            publication_date = ?,
            cover_image_url = ?,
            page_count = ?
        WHERE id = ? AND is_active = 1
        `,
        [
            category_id ?? null,
            title,
            author,
            isbn ?? null,
            description ?? null,
            publisher ?? null,
            publication_date ?? null,
            cover_image_url ?? null,
            page_count ?? null,
            id
        ]
    );

    return result.affectedRows;
};

// Soft-delete a book by deactivating it
const deactivateBook = async (id) => {
    const [result] = await db.execute(
        `
        UPDATE books
        SET is_active = 0
        WHERE id = ? AND is_active = 1
        `,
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
