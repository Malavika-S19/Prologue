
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
        genreId,
        moodsId,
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

    // Filter by genre
    if (genreId !== undefined && genreId !== null) {
        query += `
            AND EXISTS (
                SELECT 1
                FROM book_genres bg
                WHERE bg.book_id = b.id
                AND bg.genre_id = ?
            )
        `;
        params.push(genreId);
    }

    // Filter by mood
    if (moodsId !== undefined && moodsId !== null) {
        query += `
            AND EXISTS (
                SELECT 1
                FROM book_moods bm
                WHERE bm.book_id = b.id
                AND bm.mood_id = ?
            )
        `;
        params.push(moodsId);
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

// Get book search suggestions
const getBookSuggestions = async (searchTerm) => {
    if (!searchTerm || !searchTerm.trim()) {
        return [];
    }

    const term = `%${searchTerm.trim()}%`;

    const [rows] = await db.execute(
        `
        SELECT id, title, author, cover_image_url
        FROM books
        WHERE is_active = 1
        AND (
            title LIKE ?
            OR author LIKE ?
        )
        ORDER BY title ASC
        LIMIT 10
        `,
        [term, term]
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

    const [existingRows] = await db.execute(
        `SELECT id FROM books WHERE id = ? AND is_active = 1`,
        [id]
    );

    if (existingRows.length === 0) {
        return null;
    }

    await db.execute(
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

    return true;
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

// Get personalized book recommendations
const getRecommendedBooks = async (userId) => {
    const query = `
        SELECT DISTINCT
            b.*,
            c.name AS category_name
        FROM books b
        LEFT JOIN categories c
            ON b.category_id = c.id
        WHERE b.is_active = 1

        -- Exclude books in the user's reading progress
        AND NOT EXISTS (
            SELECT 1
            FROM reading_progress rp
            WHERE rp.book_id = b.id
            AND rp.user_id = ?
        )

        -- Exclude books in the user's reading history
        AND NOT EXISTS (
            SELECT 1
            FROM reading_history rh
            WHERE rh.book_id = b.id
            AND rh.user_id = ?
        )

        AND (
            -- Match genres from reading progress
            EXISTS (
                SELECT 1
                FROM book_genres bg
                WHERE bg.book_id = b.id
                AND bg.genre_id IN (
                    SELECT bg2.genre_id
                    FROM reading_progress rp
                    JOIN book_genres bg2
                        ON bg2.book_id = rp.book_id
                    WHERE rp.user_id = ?
                )
            )

            OR

            -- Match genres from reading history
            EXISTS (
                SELECT 1
                FROM book_genres bg
                WHERE bg.book_id = b.id
                AND bg.genre_id IN (
                    SELECT bg2.genre_id
                    FROM reading_history rh
                    JOIN book_genres bg2
                        ON bg2.book_id = rh.book_id
                    WHERE rh.user_id = ?
                )
            )

            OR

            -- Match moods from reading progress
            EXISTS (
                SELECT 1
                FROM book_moods bm
                WHERE bm.book_id = b.id
                AND bm.mood_id IN (
                    SELECT bm2.mood_id
                    FROM reading_progress rp
                    JOIN book_moods bm2
                        ON bm2.book_id = rp.book_id
                    WHERE rp.user_id = ?
                )
            )

            OR

            -- Match moods from reading history
            EXISTS (
                SELECT 1
                FROM book_moods bm
                WHERE bm.book_id = b.id
                AND bm.mood_id IN (
                    SELECT bm2.mood_id
                    FROM reading_history rh
                    JOIN book_moods bm2
                        ON bm2.book_id = rh.book_id
                    WHERE rh.user_id = ?
                )
            )
        )

        ORDER BY b.created_at DESC
    `;

    const [rows] = await db.execute(query, [
        userId,
        userId,
        userId,
        userId,
        userId,
        userId
    ]);

    return rows;
};

module.exports = {
    getAllBooks,
    getBookById,
    searchBooks,
    createBook,
    updateBook,
    deactivateBook,
    getRecommendedBooks,
    getBookSuggestions
};
