
const express = require("express");
const router = express.Router();

const reviewsController = require("../controllers/reviewsController");
const { authenticate } = require("../middleware/authMiddleware");

// Public routes
router.get("/book/:bookId", reviewsController.getReviewsByBook);
router.get("/:id", reviewsController.getReviewById);

// Authenticated routes
router.post("/", authenticate, reviewsController.createReview);
router.put("/:id", authenticate, reviewsController.updateReview);
router.delete("/:id", authenticate, reviewsController.deleteReview);

module.exports = router;
