const bookModel = require("../models/bookModel");

// Validate positive integer IDs
const isValidId = (id) => {
    return Number.isSafeInteger(Number(id)) && Number(id) > 0;
};

// Get all books with optional search, category and sorting filters
const getAllBooks = async (req, res, next) => {
    try {
        const { q, categoryId, genreId, moodsId, sortBy } = req.query;

        if (q !== undefined && typeof q !== "string") {
            return res.status(400).json({
                success: false,
                message: "Search term must be text"
            });
        }
        if (categoryId !== undefined && !isValidId(categoryId)) {
    return res.status(400).json({
        success: false,
        message: "Invalid category ID"
    });
}

if (genreId !== undefined && !isValidId(genreId)) {
    return res.status(400).json({
        success: false,
        message: "Invalid genre ID"
    });
}

if (moodsId !== undefined && !isValidId(moodsId)) {
    return res.status(400).json({
        success: false,
        message: "Invalid mood ID"
    });
}

        const filters = {
            searchTerm: q,
            categoryId: categoryId === undefined
                ? undefined
                : Number(categoryId),
            genreId: genreId === undefined
                ? undefined
                : Number(genreId),
             moodsId: moodsId === undefined
                ? undefined
                : Number(moodsId),
            sortBy: sortBy || "newest"
        };

        const books = await bookModel.getAllBooks(filters);

        res.status(200).json({
            success: true,
            count: books.length,
            data: books
        });
    } catch (error) {
        next(error);
    }
};
// Get personalized book recommendations
const getRecommendedBooks = async (req, res, next) => {
    try {
        const recommendations =
            await bookModel.getRecommendedBooks(req.user.id);

        return res.status(200).json({
            success: true,
            count: recommendations.length,
            data: recommendations
        });
    } catch (error) {
        next(error);
    }
};

// Get a single book by ID
const getBookById = async (req, res, next) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid book ID"
            });
        }

        const book = await bookModel.getBookById(Number(id));

        if (!book) {
            return res.status(404).json({
                success: false,
                message: "Book not found"
            });
        }

        res.status(200).json({
            success: true,
            data: book
        });
    } catch (error) {
        next(error);
    }
};

// Search books
const searchBooks = async (req, res, next) => {
    try {
        const searchTerm = req.query.q;

        if (
            typeof searchTerm !== "string" ||
            !searchTerm.trim()
        ) {
            return res.status(400).json({
                success: false,
                message: "Please provide a valid search term"
            });
        }

        const books = await bookModel.searchBooks(searchTerm.trim());

        res.status(200).json({
            success: true,
            count: books.length,
            data: books
        });
    } catch (error) {
        next(error);
    }
};
// Get book search suggestions
const getBookSuggestions = async (req, res, next) => {
    try {
        const searchTerm = req.query.q;

        if (
            typeof searchTerm !== "string" ||
            !searchTerm.trim()
        ) {
            return res.status(400).json({
                success: false,
                message: "Please provide a valid search term."
            });
        }

        const suggestions =
            await bookModel.getBookSuggestions(searchTerm.trim());

        return res.status(200).json({
            success: true,
            count: suggestions.length,
            data: suggestions
        });
    } catch (error) {
        next(error);
    }
};

// Add a new book
const createBook = async (req, res, next) => {
    try {
        const {
            title,
            author,
            page_count
        } = req.body;

        if (
            typeof title !== "string" ||
            !title.trim() ||
            typeof author !== "string" ||
            !author.trim()
        ) {
            return res.status(400).json({
                success: false,
                message: "Title and author are required"
            });
        }

        if (
            page_count !== undefined &&
            page_count !== null &&
            (
                !Number.isSafeInteger(Number(page_count)) ||
                Number(page_count) <= 0
            )
        ) {
            return res.status(400).json({
                success: false,
                message: "Page count must be a positive integer"
            });
        }

        const bookId = await bookModel.createBook({
            ...req.body,
            title: title.trim(),
            author: author.trim(),
            page_count: page_count === undefined || page_count === null
                ? null
                : Number(page_count)
        });

        res.status(201).json({
            success: true,
            message: "Book added successfully",
            data: { id: bookId }
        });
    } catch (error) {
        next(error);
    }
};

// Update a book (all required fields must be supplied)
const updateBook = async (req, res, next) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid book ID"
            });
        }

        const { title, author, page_count } = req.body;

        if (
            typeof title !== "string" ||
            !title.trim() ||
            typeof author !== "string" ||
            !author.trim()
        ) {
            return res.status(400).json({
                success: false,
                message: "Title and author are required"
            });
        }

        if (
            page_count !== undefined &&
            page_count !== null &&
            (
                !Number.isSafeInteger(Number(page_count)) ||
                Number(page_count) <= 0
            )
        ) {
            return res.status(400).json({
                success: false,
                message: "Page count must be a positive integer"
            });
        }

        const affectedRows = await bookModel.updateBook(
            Number(id),
            {
                ...req.body,
                title: title.trim(),
                author: author.trim(),
                page_count: page_count === undefined || page_count === null
                    ? null
                    : Number(page_count)
            }
        );

        if (affectedRows===null) {
            return res.status(404).json({
                success: false,
                message: "Book not found or no changes made"
            });
        }

        res.status(200).json({
            success: true,
            message: "Book updated successfully"
        });
    } catch (error) {
        next(error);
    }
};

// Deactivate a book without permanently deleting it
const deactivateBook = async (req, res, next) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid book ID"
            });
        }

        const affectedRows = await bookModel.deactivateBook(Number(id));

        if (!affectedRows) {
            return res.status(404).json({
                success: false,
                message: "Book not found or already deactivated"
            });
        }

        res.status(200).json({
            success: true,
            message: "Book deactivated successfully"
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    getAllBooks,
    getBookById,
    searchBooks,
    getRecommendedBooks,
    getBookSuggestions,
    createBook,
    updateBook,
    deactivateBook
};