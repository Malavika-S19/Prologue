
const db = require("../config/db");

const { transaction } = require("./storyBookmarkModel");
const { lockAdmin } = require("./adminDashboardModel");

async function withAdminWrite(adminId, operation) {
    return transaction(async connection => {
        await lockAdmin(connection, adminId);
        return operation(connection);
    });
}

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
        sortBy = "newest",
        page = 1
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
                b.title LIKE ? ESCAPE '!'
                OR b.author LIKE ? ESCAPE '!'
                OR b.isbn LIKE ? ESCAPE '!'
            )
        `;

        const escaped = searchTerm.trim().replace(/[!%_]/g, c => "!" + c);
        const term = `%${escaped}%`;
        params.push(term, term, term);
    }

    // Filter by category
    if (categoryId !== undefined && categoryId !== null) {
        query += ` AND b.category_id = CAST(? AS UNSIGNED)`;
        params.push(categoryId);
    }

    // Apply a safe sorting option
    const orderBy = Object.hasOwn(SORT_OPTIONS, sortBy)
        ? SORT_OPTIONS[sortBy]
        : SORT_OPTIONS.newest;
    if (!Number.isInteger(page) || page < 1 || page > 9999) {
        const error = new Error("Invalid book page.");
        error.code = "INVALID_BOOK_INPUT";
        throw error;
    }

    query += ` ORDER BY ${orderBy}, b.id DESC LIMIT ? OFFSET ?`;

    params.push(21, (page - 1) * 20);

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
        WHERE b.id = CAST(? AS UNSIGNED) AND b.is_active = 1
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
async function validateCategory(connection, categoryId) {
    if (categoryId === null || categoryId === undefined) {
        return;
    }

    const [rows] = await connection.execute(
        "SELECT id FROM categories WHERE id = CAST(? AS UNSIGNED) FOR SHARE",
        [categoryId]
    );

    if (rows.length === 0) {
        const error = new Error("Invalid book category.");
        error.code = "INVALID_BOOK_INPUT";
        throw error;
    }
}

const createBook = async (adminId, book) => withAdminWrite(adminId, async connection => {
    await validateCategory(connection, book.category_id);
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

    const [result] = await connection.execute(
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
        VALUES (CAST(? AS UNSIGNED), ?, ?, ?, ?, ?, ?, ?, ?)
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

    const [[inserted]] = await connection.query(
        "SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id"
    );

    return inserted.id;
});

// Update book details
const updateBook = async (adminId, id, book) => withAdminWrite(adminId, async connection => {
    await validateCategory(connection, book.category_id);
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

    const [result] = await connection.execute(
        `
        UPDATE books
        SET
            category_id = CAST(? AS UNSIGNED),
            title = ?,
            author = ?,
            isbn = ?,
            description = ?,
            publisher = ?,
            publication_date = ?,
            cover_image_url = ?,
            page_count = ?
        WHERE id = CAST(? AS UNSIGNED) AND is_active = 1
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
});

// Soft-delete a book by deactivating it
const deactivateBook = async (adminId, id) => withAdminWrite(adminId, async connection => {
    const [result] = await connection.execute(
        `
        UPDATE books
        SET is_active = 0
        WHERE id = CAST(? AS UNSIGNED) AND is_active = 1
        `,
        [id]
    );

    return result.affectedRows;
});

module.exports = {
    getAllBooks,
    getBookById,
    searchBooks,
    createBook,
    updateBook,
    deactivateBook
};
