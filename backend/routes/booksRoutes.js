
const express = require("express");
const router = express.Router();

const booksController = require("../controllers/booksController");

const { authenticate } = require("../middleware/authMiddleware");
const { allowRoles } = require("../middleware/roleMiddleware");

// PUBLIC ROUTES

router.get("/", booksController.getAllBooks);

router.get("/search", booksController.searchBooks);

// Book search suggestions
router.get(
    "/suggestions",
    booksController.getBookSuggestions
);

// Get personalized book recommendations
router.get(
    "/recommendations",
    authenticate,
    booksController.getRecommendedBooks
);

router.get("/:id", booksController.getBookById);

// ADMIN ROUTES

router.post(
    "/",
    authenticate,
    allowRoles("admin"),
    booksController.createBook
);

router.put(
    "/:id",
    authenticate,
    allowRoles("admin"),
    booksController.updateBook
);

router.patch(
    "/:id/deactivate",
    authenticate,
    allowRoles("admin"),
    booksController.deactivateBook
);

module.exports = router;
