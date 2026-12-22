
const readingProgressModel = require("../models/readingProgressModel");
const pool = require("../config/db");
// Validate positive integer IDs
const isValidId = (id) => {
    return Number.isSafeInteger(Number(id)) && Number(id) > 0;
};

// Get all reading progress records
const getAllReadingProgress = async (req, res, next) => {
    try {
        const progress = await readingProgressModel.getAllReadingProgress(req.user.id);

        res.status(200).json({
            success: true,
            count: progress.length,
            data: progress
        });
    } catch (error) {
        next(error);
    }
};

// Get progress for one book
const getReadingProgressByBook = async (req, res, next) => {
    try {
        const { bookId } = req.params;

        if (!isValidId(bookId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid book ID."
            });
        }

        const progress = await readingProgressModel.getReadingProgressByBook(
            req.user.id,
            Number(bookId)
        );

        if (!progress) {
            return res.status(404).json({
                success: false,
                message: "Reading progress not found."
            });
        }

        res.status(200).json({
            success: true,
            data: progress
        });
    } catch (error) {
        next(error);
    }
};

// Create or update reading progress
const saveReadingProgress = async (req, res, next) => {
    try {
        const { book_id, current_page } = req.body;

        if (!isValidId(book_id)) {
            return res.status(400).json({
                success: false,
                message: "Valid book_id is required."
            });
        }

        if (!Number.isSafeInteger(current_page) || current_page < 0) {
            return res.status(400).json({
                success: false,
                message: "current_page must be a non-negative integer."
            });
        }

        // Check whether the book exists and retrieve its page count
        const [books] = await pool.query(
            "SELECT page_count FROM books WHERE id = ? AND is_active = 1",
            [Number(book_id)]
        );

        if (books.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Book not found."
            });
        }

        const pageCount = books[0].page_count;

        if (pageCount === null || pageCount<=0 || current_page > pageCount) {
            return res.status(400).json({
                success: false,
                message: "Current page cannot exceed the book's page count."
            });
        }

        const progressPercent = pageCount === 0
            ? 0
            : Number(((current_page / pageCount) * 100).toFixed(2));

        const savedProgress = await readingProgressModel.saveReadingProgress(
            req.user.id,
            Number(book_id),
            current_page,
            progressPercent
        );

        res.status(200).json({
            success: true,
            message: "Reading progress saved successfully.",
            data: savedProgress
        });
    } catch (error) {
        next(error);
    }
};

// Delete reading progress
const deleteReadingProgress = async (req, res, next) => {
    try {
        const { bookId } = req.params;

        if (!isValidId(bookId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid book ID."
            });
        }

        const deleted = await readingProgressModel.deleteReadingProgress(
            req.user.id,
            Number(bookId)
        );

        if (!deleted) {
            return res.status(404).json({
                success: false,
                message: "Reading progress not found."
            });
        }

        res.status(200).json({
            success: true,
            message: "Reading progress deleted successfully."
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    getAllReadingProgress,
    getReadingProgressByBook,
    saveReadingProgress,
    deleteReadingProgress
};
