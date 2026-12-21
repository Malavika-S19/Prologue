"use strict";

const reviews = require(
    "../models/storyReviewModel"
);

const queries = require(
    "../models/storyReviewQueryModel"
);

const errors = Object.freeze({
    INVALID_LIBRARY_INPUT: [
        400, "Invalid story identifier."
    ],
    INVALID_REVIEW_INPUT: [
        400, "Invalid review input."
    ],
    LIBRARY_USER_INELIGIBLE: [
        403, "Account is not eligible."
    ],
    LIBRARY_STORY_NOT_FOUND: [
        404, "Story not found."
    ],
    STORY_NOT_COMPLETED: [
        409, "Complete the story before reviewing it."
    ],
    REVIEW_NOT_FOUND: [
        404, "Review not found."
    ],
    REVIEW_MODERATED: [
        403, "This review is restricted by moderation."
    ]
});

function endpoint(handler) {
    return async (req, res, next) => {
        try {
            await handler(req, res);
        } catch (error) {
            if (Object.hasOwn(errors, error.code)) {
                const known = errors[error.code];

                return res.status(known[0]).json({
                    message: known[1],
                    code: error.code
                });
            }

            if (error.code === "ER_DUP_ENTRY") {
                return res.status(409).json({
                    message: "Review already exists."
                });
            }

            next(error);
        }
    };
}

const saveReview = endpoint(async (req, res) => {
    const result = await reviews.saveReview(
        req.user.id,
        req.params.storyId,
        req.body
    );

    res.status(result.created ? 201 : 200)
        .json(result);
});

const deleteReview = endpoint(async (req, res) => {
    const result = await reviews.deleteReview(
        req.user.id,
        req.params.storyId
    );

    res.json(result);
});

const ratingSummary = endpoint(async (req, res) => {
    res.json(await queries.getRatingSummary(
        req.user.id,
        req.params.storyId
    ));
});

const listReviews = endpoint(async (req, res) => {
    res.json(await queries.listReviews(
        req.user.id,
        req.params.storyId,
        req.query
    ));
});

const myReview = endpoint(async (req, res) => {
    const result = await queries.getMyReview(
        req.user.id,
        req.params.storyId
    );

    if (!result) {
        return res.status(404).json({
            message: "Review not found.",
            code: "REVIEW_NOT_FOUND"
        });
    }

    res.json(result);
});

const myHistory = endpoint(async (req, res) => {
    res.json(await queries.listMyReviews(
        req.user.id,
        req.query
    ));
});

module.exports = {
    saveReview,
    deleteReview,
    ratingSummary,
    listReviews,
    myReview,
    myHistory
};
