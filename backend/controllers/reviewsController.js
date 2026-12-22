
const reviewsModel = require("../models/reviewsModel");

const isValidId = (id) => {
    return Number.isSafeInteger(Number(id)) && Number(id) > 0;
};

const isValidRating = (rating) => {
    return Number.isInteger(rating) && rating >= 1 && rating <= 5;
};

// Get approved reviews for a book
const getReviewsByBook = async (req, res, next) => {
    try {
        const { bookId } = req.params;

        if (!isValidId(bookId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid book ID."
            });
        }

        const reviews = await reviewsModel.getReviewsByBook(bookId);

        return res.status(200).json({
            success: true,
            count: reviews.length,
            data: reviews
        });
    } catch (error) {
        next(error);
    }
};

// Get one approved review
const getReviewById = async (req, res, next) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid review ID."
            });
        }

        const review = await reviewsModel.getReviewById(id);

        if (!review) {
            return res.status(404).json({
                success: false,
                message: "Review not found."
            });
        }

        return res.status(200).json({
            success: true,
            data: review
        });
    } catch (error) {
        next(error);
    }
};

// Create a review
const createReview = async (req, res, next) => {
    try {
        const { book_id, rating, review_text } = req.body;

        if (!isValidId(book_id)) {
            return res.status(400).json({
                success: false,
                message: "A valid book ID is required."
            });
        }

        if (!isValidRating(rating)) {
            return res.status(400).json({
                success: false,
                message: "Rating must be a whole number between 1 and 5."
            });
        }

        if (
            review_text !== undefined &&
            review_text !== null &&
            typeof review_text !== "string"
        ) {
            return res.status(400).json({
                success: false,
                message: "Review text must be a string."
            });
        }

        const reviewId = await reviewsModel.createReview(
            req.user.id,
            book_id,
            rating,
            review_text?.trim() || null
        );

        return res.status(201).json({
            success: true,
            message: "Review submitted and is awaiting moderation.",
            data: { id: reviewId }
        });
    } catch (error) {
        next(error);
    }
};

const updateReview = async (id, userId, rating, reviewText) => {
    const [existingReview] = await pool.query(
        `SELECT id FROM book_reviews
         WHERE id = ? AND user_id = ?`,
        [id, userId]
    );

    if (existingReview.length === 0) {
        return null;
    }

    await pool.query(
        `UPDATE book_reviews
         SET rating = ?,
             review_text = ?,
             moderation_status = 'pending'
         WHERE id = ? AND user_id = ?`,
        [rating, reviewText, id, userId]
    );

    return true;
};

// Delete your own review
const deleteReview = async (req, res, next) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid review ID."
            });
        }

        const affectedRows = await reviewsModel.deleteReview(
            id,
            req.user.id
        );

        if (affectedRows===null) {
            return res.status(404).json({
                success: false,
                message: "Review not found or you do not own it."
            });
        }

        return res.status(200).json({
            success: true,
            message: "Review deleted successfully."
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    getReviewsByBook,
    getReviewById,
    createReview,
    updateReview,
    deleteReview
};
