
const readingListsModel = require("../models/readingListsModel");
const achievementsModel = require("../models/achievementsModel");

const isValidId = (id) => {
    return Number.isSafeInteger(Number(id)) && Number(id) > 0;
};

// GET all reading lists
const getAllReadingLists = async (req, res, next) => {
    try {
        const lists = await readingListsModel.getAllReadingLists(req.user.id);

        res.status(200).json({
            success: true,
            count: lists.length,
            data: lists
        });
    } catch (error) {
        next(error);
    }
};

// GET one reading list
const getReadingListById = async (req, res, next) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid reading list ID."
            });
        }

        const list = await readingListsModel.getReadingListById(
            Number(id),
            req.user.id
        );

        if (!list) {
            return res.status(404).json({
                success: false,
                message: "Reading list not found."
            });
        }

        res.status(200).json({
            success: true,
            data: list
        });
    } catch (error) {
        next(error);
    }
};

// CREATE a reading list
const createReadingList = async (req, res, next) => {
    try {
        const { name, description, is_public = false } = req.body;

        if (typeof name !== "string" || !name.trim() || name.trim().length > 150) {
            return res.status(400).json({
                success: false,
                message: "Name is required and must not exceed 150 characters."
            });
        }

        if (
            description !== undefined &&
            description !== null &&
            typeof description !== "string"
        ) {
            return res.status(400).json({
                success: false,
                message: "Description must be a string or null."
            });
        }

        if (typeof is_public !== "boolean" && is_public !== 0 && is_public !== 1) {
            return res.status(400).json({
                success: false,
                message: "is_public must be true or false."
            });
        }

        const list = await readingListsModel.createReadingList(req.user.id, {
            name: name.trim(),
            description,
            is_public: is_public ? 1 : 0
        });

        res.status(201).json({
            success: true,
            message: "Reading list created successfully.",
            data: list
        });
    } catch (error) {
        next(error);
    }
};

// UPDATE a reading list
const updateReadingList = async (req, res, next) => {
    try {
        const { id } = req.params;
        const { name, description, is_public = false } = req.body;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid reading list ID."
            });
        }

        if (typeof name !== "string" || !name.trim() || name.trim().length > 150) {
            return res.status(400).json({
                success: false,
                message: "Name is required and must not exceed 150 characters."
            });
        }

        if (
            description !== undefined &&
            description !== null &&
            typeof description !== "string"
        ) {
            return res.status(400).json({
                success: false,
                message: "Description must be a string or null."
            });
        }

        if (typeof is_public !== "boolean" && is_public !== 0 && is_public !== 1) {
            return res.status(400).json({
                success: false,
                message: "is_public must be true or false."
            });
        }

        const list = await readingListsModel.updateReadingList(
            Number(id),
            req.user.id,
            {
                name: name.trim(),
                description,
                is_public: is_public ? 1 : 0
            }
        );

        if (!list) {
            return res.status(404).json({
                success: false,
                message: "Reading list not found."
            });
        }

        res.status(200).json({
            success: true,
            message: "Reading list updated successfully.",
            data: list
        });
    } catch (error) {
        next(error);
    }
};

// DELETE a reading list
const deleteReadingList = async (req, res, next) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid reading list ID."
            });
        }

        const deleted = await readingListsModel.deleteReadingList(
            Number(id),
            req.user.id
        );

        if (!deleted) {
            return res.status(404).json({
                success: false,
                message: "Reading list not found."
            });
        }

        res.status(200).json({
            success: true,
            message: "Reading list deleted successfully."
        });
    } catch (error) {
        next(error);
    }
};

// GET books in a reading list
const getBooksInReadingList = async (req, res, next) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid reading list ID."
            });
        }

        const list = await readingListsModel.getReadingListById(
            Number(id),
            req.user.id
        );

        if (!list) {
            return res.status(404).json({
                success: false,
                message: "Reading list not found."
            });
        }

        const books = await readingListsModel.getBooksInReadingList(
            Number(id),
            req.user.id
        );

        res.status(200).json({
            success: true,
            count: books.length,
            data: books
        });
    } catch (error) {
        next(error);
    }
};

// ADD a book to a reading list
const addBookToReadingList = async (req, res, next) => {
    try {
        const { id } = req.params;
        const { book_id } = req.body;

        if (!isValidId(id) || !isValidId(book_id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid reading list ID or book ID."
            });
        }

        const result = await readingListsModel.addBookToReadingList(
            Number(id),
            req.user.id,
            Number(book_id)
        );

        if (!result) {
            return res.status(404).json({
                success: false,
                message: "Reading list not found."
            });
        }

        res.status(201).json({
            success: true,
            message: "Book added to reading list successfully.",
            data: result
        });
    } catch (error) {
        if (error.code === "ER_DUP_ENTRY") {
            return res.status(409).json({
                success: false,
                message: "This book is already in the reading list."
            });
        }

        next(error);
    }
};

// UPDATE a book's reading status
const updateBookInReadingList = async (req, res, next) => {
    try {
        const { id, bookId } = req.params;
        const { reading_status } = req.body;

        if (!isValidId(id) || !isValidId(bookId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid reading list ID or book ID."
            });
        }

        const allowedStatuses = [
            "want_to_read",
            "currently_reading",
            "completed"
        ];

        if (!allowedStatuses.includes(reading_status)) {
            return res.status(400).json({
                success: false,
                message: "Invalid reading status."
            });
        }

        const updated = await readingListsModel.updateBookInReadingList(
            Number(id),
            req.user.id,
            Number(bookId),
            reading_status
        );

        if (!updated) {
            return res.status(404).json({
                success: false,
                message: "Book not found in this reading list."
            });
        }

        // Award achievements without affecting the successful status update
        let achievementData = null;

        if (reading_status === "completed") {
            try {
                const achievementResult =
                    await achievementsModel.awardBookCompletionAchievements(
                        req.user.id
                    );

                achievementData = {
                    completedBooks: achievementResult.completedBooks,
                    newlyAwarded: achievementResult.newlyAwarded
                };
            } catch (achievementError) {
                console.error(
                    "Book completion achievement awarding failed:",
                    achievementError.code || achievementError.message
                );
            }
        }

        res.status(200).json({
            success: true,
            message: "Reading status updated successfully.",
            achievements: achievementData
        });
    } catch (error) {
        next(error);
    }
};

// REMOVE a book from a reading list
const removeBookFromReadingList = async (req, res, next) => {
    try {
        const { id, bookId } = req.params;

        if (!isValidId(id) || !isValidId(bookId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid reading list ID or book ID."
            });
        }

        const deleted = await readingListsModel.removeBookFromReadingList(
            Number(id),
            req.user.id,
            Number(bookId)
        );

        if (!deleted) {
            return res.status(404).json({
                success: false,
                message: "Book not found in this reading list."
            });
        }

        res.status(200).json({
            success: true,
            message: "Book removed from reading list successfully."
        });
    } catch (error) {
        next(error);
    }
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
