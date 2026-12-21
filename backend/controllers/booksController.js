const bookModel = require("../models/bookModel");

// Get all books
const getAllBooks = async (req, res, next) => {
    try {
        const books = await bookModel.getAllBooks();

        res.status(200).json({
            success: true,
            count: books.length,
            data: books
        });
    } catch (error) {
        next(error);
    }
};

// Get book by ID
const getBookById = async (req, res, next) => {
    try {
        const id = Number(req.params.id);

        if (!Number.isSafeInteger(id) || id <= 0) {
            return res.status(400).json({
                success: false,
                message: "Invalid book ID"
            });
        }

        const book = await bookModel.getBookById(id);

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

        if (!searchTerm || !searchTerm.trim()) {
            return res.status(400).json({
                success: false,
                message: "Please provide a search term"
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

// Add a book
const createBook = async (req, res, next) => {
    try {
        const {
            title,
            author,
            page_count
        } = req.body;

        if (!title || !title.trim() || !author || !author.trim()) {
            return res.status(400).json({
                success: false,
                message: "Title and author are required"
            });
        }

        if (
            page_count !== undefined &&
            (!Number.isInteger(Number(page_count)) || Number(page_count) <= 0)
        ) {
            return res.status(400).json({
                success: false,
                message: "Page count must be a positive number"
            });
        }

        const bookId = await bookModel.createBook(req.body);

        res.status(201).json({
            success: true,
            message: "Book added successfully",
            data: { id: bookId }
        });
    } catch (error) {
        next(error);
    }
};

// Update a book
const updateBook = async (req, res, next) => {
    try {
        const id = Number(req.params.id);

        if (!Number.isSafeInteger(id) || id <= 0) {
            return res.status(400).json({
                success: false,
                message: "Invalid book ID"
            });
        }

        const { title, author } = req.body;

        if (
            !title || !title.trim() ||
            !author || !author.trim()
        ) {
            return res.status(400).json({
                success: false,
                message: "Title and author are required"
            });
        }

        const affectedRows = await bookModel.updateBook(id, req.body);

        if (!affectedRows) {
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

// Deactivate a book
const deactivateBook = async (req, res, next) => {
    try {
        const id = Number(req.params.id);

        if (!Number.isSafeInteger(id) || id <= 0) {
            return res.status(400).json({
                success: false,
                message: "Invalid book ID"
            });
        }

        const affectedRows = await bookModel.deactivateBook(id);

        if (!affectedRows) {
            return res.status(404).json({
                success: false,
                message: "Book not found"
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
    createBook,
    updateBook,
    deactivateBook
};