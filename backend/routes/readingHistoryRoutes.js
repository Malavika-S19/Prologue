
const express = require("express");
const router = express.Router();

const readingHistoryController = require("../controllers/readingHistoryController");
const { authenticate } = require("../middleware/authMiddleware");

// All reading history routes require authentication
router.use(authenticate);

// Get all reading history
router.get("/", readingHistoryController.getReadingHistory);

// Get reading history for a particular book
router.get("/book/:bookId", readingHistoryController.getReadingHistoryByBook);

// Record a reading session
router.post("/", readingHistoryController.createReadingHistory);

// Delete a reading history record
router.delete("/:id", readingHistoryController.deleteReadingHistory);

module.exports = router;
