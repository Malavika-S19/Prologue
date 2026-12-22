"use strict";

const express = require("express");
const { rateLimit } = require("express-rate-limit");

const booksController = require("../controllers/booksController");
const { authenticate } = require("../middleware/authMiddleware");
const { allowRoles } = require("../middleware/roleMiddleware");

const router = express.Router();

const readLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 120,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: {
        success: false,
        message: "Too many book requests."
    }
});

const writeLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: {
        success: false,
        message: "Too many book management requests."
    }
});

router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
});

// Public catalogue

router.get(
    "/",
    readLimiter,
    booksController.getAllBooks
);

router.get(
    "/search",
    readLimiter,
    booksController.searchBooks
);

router.get(
    "/:id",
    readLimiter,
    booksController.getBookById
);

// Administrator management

router.post(
    "/",
    authenticate,
    allowRoles("admin"),
    writeLimiter,
    booksController.createBook
);

router.put(
    "/:id",
    authenticate,
    allowRoles("admin"),
    writeLimiter,
    booksController.updateBook
);

router.patch(
    "/:id/deactivate",
    authenticate,
    allowRoles("admin"),
    writeLimiter,
    booksController.deactivateBook
);

module.exports = router;
