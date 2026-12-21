
const express = require("express");
const router = express.Router();

const booksController = require("../controllers/booksController");

// Shared middleware will be imported after syncing
// authMiddleware.js and roleMiddleware.js.

// const { authenticate } = require("../middleware/authMiddleware");
// const { allowRoles } = require("../middleware/roleMiddleware");

// ==========================================
// PUBLIC ROUTES
// ==========================================

// Get all books with optional search, category and sorting
router.get("/", booksController.getAllBooks);

// Search books by title, author or ISBN
router.get("/search", booksController.searchBooks);

// Get a single book by ID
router.get("/:id", booksController.getBookById);


// ==========================================
// ADMIN ROUTES
// Add after shared middleware is available
// ==========================================

// router.post(
//     "/",
//     authenticate,
//     allowRoles("admin"),
//     booksController.createBook
// );

// router.put(
//     "/:id",
//     authenticate,
//     allowRoles("admin"),
//     booksController.updateBook
// );

// router.patch(
//     "/:id/deactivate",
//     authenticate,
//     allowRoles("admin"),
//     booksController.deactivateBook
// );

module.exports = router;
