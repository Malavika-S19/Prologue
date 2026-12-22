
const express = require("express");
const router = express.Router();

const readingProgressController = require("../controllers/readingProgressController");
const { authenticate } = require("../middleware/authMiddleware");

// All reading progress routes require login
router.use(authenticate);

// Get all reading progress records
router.get("/", readingProgressController.getAllReadingProgress);

// Get progress for a particular book
router.get("/book/:bookId", readingProgressController.getReadingProgressByBook);

// Create or update reading progress
router.post("/", readingProgressController.saveReadingProgress);

// Delete reading progress for a book
router.delete("/book/:bookId", readingProgressController.deleteReadingProgress);

module.exports = router;
