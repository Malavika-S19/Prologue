"use strict";

const express = require("express");
const { rateLimit } = require("express-rate-limit");

const controller = require(
    "../controllers/storyReviewController"
);

const router = express.Router();

const writeLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 60,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: {
        message: "Too many review requests."
    }
});

router.get(
    "/history",
    controller.myHistory
);

router.get(
    "/:storyId/summary",
    controller.ratingSummary
);

router.get(
    "/:storyId/mine",
    controller.myReview
);

router.get(
    "/:storyId",
    controller.listReviews
);

router.put(
    "/:storyId/mine",
    writeLimiter,
    controller.saveReview
);

router.delete(
    "/:storyId/mine",
    writeLimiter,
    controller.deleteReview
);

module.exports = router;
