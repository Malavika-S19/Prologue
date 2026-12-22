
const express = require("express");
const router = express.Router();

const readingListsController = require("../controllers/readingListsController");
const { authenticate } = require("../middleware/authMiddleware");

// All reading-list routes require login
router.use(authenticate);

// Get all reading lists
router.get("/", readingListsController.getAllReadingLists);

// Get books in a reading list
router.get("/:id/books", readingListsController.getBooksInReadingList);

// Add a book to a reading list
router.post("/:id/books", readingListsController.addBookToReadingList);

// Update a book's reading status
router.put(
    "/:id/books/:bookId",
    readingListsController.updateBookInReadingList
);

// Remove a book from a reading list
router.delete(
    "/:id/books/:bookId",
    readingListsController.removeBookFromReadingList
);

// Get one reading list
router.get("/:id", readingListsController.getReadingListById);

// Create a reading list
router.post("/", readingListsController.createReadingList);

// Update a reading list
router.put("/:id", readingListsController.updateReadingList);

// Delete a reading list
router.delete("/:id", readingListsController.deleteReadingList);

module.exports = router;