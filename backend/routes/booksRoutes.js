const express = require("express");
const router = express.Router();

const booksController = require("../controllers/booksController");

// Public routes
router.get("/", booksController.getAllBooks);
router.get("/search", booksController.searchBooks);
router.get("/:id", booksController.getBookById);

// Admin routes will be added after syncing
// the shared authentication middleware.

module.exports = router;