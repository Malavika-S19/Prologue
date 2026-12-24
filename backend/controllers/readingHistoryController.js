
const readingHistoryModel = require("../models/readingHistoryModel");
const achievementsModel = require("../models/achievementsModel");
const pool = require("../config/db");

// Validate positive integer IDs
const isValidId = (id) => {
    const value = Number(id);
    return Number.isSafeInteger(value) && value > 0;
};

// Get all reading history
const getReadingHistory = async (req, res, next) => {
    try {
        const userId = req.user.id;
        const history =
            await readingHistoryModel.getReadingHistory(userId);

        res.status(200).json({
            success: true,
            count: history.length,
            data: history
        });
    } catch (error) {
        next(error);
    }
};

// Get reading history for a particular book
const getReadingHistoryByBook = async (req, res, next) => {
    try {
        const { bookId } = req.params;

        if (!isValidId(bookId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid book ID."
            });
        }

        const userId = req.user.id;
        const history =
            await readingHistoryModel.getReadingHistoryByBook(
                userId,
                Number(bookId)
            );

        res.status(200).json({
            success: true,
            count: history.length,
            data: history
        });
    } catch (error) {
        next(error);
    }
};

// Create a reading history record
const createReadingHistory = async (req, res, next) => {
    try {
        const {
            book_id,
            pages_read = 0,
            minutes_read = 0,
            activity_date
        } = req.body;

        if (!isValidId(book_id)) {
            return res.status(400).json({
                success: false,
                message: "Valid book_id is required."
            });
        }

        if (
            !Number.isSafeInteger(pages_read) ||
            pages_read < 0 ||
            !Number.isSafeInteger(minutes_read) ||
            minutes_read < 0
        ) {
            return res.status(400).json({
                success: false,
                message:
                    "pages_read and minutes_read must be non-negative integers."
            });
        }

        // Validate activity date format and actual calendar date
        if (
            !activity_date ||
            !/^\d{4}-\d{2}-\d{2}$/.test(activity_date) ||
            Number.isNaN(
                Date.parse(`${activity_date}T00:00:00Z`)
            ) ||
            new Date(
                `${activity_date}T00:00:00Z`
            ).toISOString().slice(0, 10) !== activity_date
        ) {
            return res.status(400).json({
                success: false,
                message:
                    "A valid activity_date in YYYY-MM-DD format is required."
            });
        }

        // Prevent future activity dates
        if (
            activity_date >
            new Date().toISOString().slice(0, 10)
        ) {
            return res.status(400).json({
                success: false,
                message: "Activity date cannot be in the future."
            });
        }

        // Check whether the book exists and is active
        const [books] = await pool.query(
            "SELECT id FROM books WHERE id = ? AND is_active = 1",
            [Number(book_id)]
        );

        if (books.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Book not found."
            });
        }

        // Save reading history
        const historyId =
            await readingHistoryModel.createReadingHistory(
                req.user.id,
                Number(book_id),
                pages_read,
                minutes_read,
                activity_date
            );

        // Store achievement results independently
        let achievementData = {
            totalPagesRead: null,
            newlyAwarded: 0,
            longestStreak: null,
            newlyAwardedStreaks: 0
        };

        // Award page-reading achievements
        try {
            const achievementResult =
                await achievementsModel.awardPagesReadAchievements(
                    req.user.id
                );

            achievementData.totalPagesRead =
                achievementResult.totalPagesRead;

            achievementData.newlyAwarded =
                achievementResult.newlyAwarded;
        } catch (error) {
            console.error(
                "Page achievement awarding failed:",
                error.code || error.message
            );
        }

        // Award reading-streak achievements independently
        try {
            const streakResult =
                await achievementsModel.awardReadingStreakAchievements(
                    req.user.id
                );

            achievementData.longestStreak =
                streakResult.longestStreak;

            achievementData.newlyAwardedStreaks =
                streakResult.newlyAwarded;
        } catch (error) {
            console.error(
                "Reading streak achievement awarding failed:",
                error.code || error.message
            );
        }

        res.status(201).json({
            success: true,
            message: "Reading history recorded successfully.",
            data: {
                id: historyId
            },
            achievements: achievementData
        });
    } catch (error) {
        next(error);
    }
};

// Delete a reading history record
const deleteReadingHistory = async (req, res, next) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid history ID."
            });
        }

        const deleted =
            await readingHistoryModel.deleteReadingHistory(
                req.user.id,
                Number(id)
            );

        if (!deleted) {
            return res.status(404).json({
                success: false,
                message: "Reading history record not found."
            });
        }

        res.status(200).json({
            success: true,
            message: "Reading history deleted successfully."
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    getReadingHistory,
    getReadingHistoryByBook,
    createReadingHistory,
    deleteReadingHistory
};
