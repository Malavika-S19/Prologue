"use strict";

const express = require("express");

const { rateLimit } = require("express-rate-limit");

const {
    allowRoles
} = require("../middleware/roleMiddleware");

const controller = require(
    "../controllers/storyModerationController"
);

const router = express.Router();

router.use(allowRoles("admin", "moderator"));

const writeLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 60,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: {
        message: "Too many moderation requests."
    }
});

router.get(
    "/publications",
    controller.queue
);

router.get(
    "/publications/:publicationId",
    controller.publication
);

router.get(
    "/publications/:publicationId/chapters/:snapshotId",
    controller.chapter
);

router.get(
    "/publications/:publicationId/history",
    controller.history
);

router.post(
    "/publications/:publicationId/action",
    writeLimiter,
    controller.moderate
);

router.get(
    "/reports",
    controller.reportQueue
);

router.post(
    "/reports/:reportId/review",
    writeLimiter,
    controller.beginReportReview
);

router.post(
    "/reports/:reportId/resolve",
    writeLimiter,
    controller.resolveReport
);

const reviewController = require(
    "../controllers/storyReviewModerationController"
);

router.get(
    "/reviews",
    allowRoles("admin"),
    reviewController.list
);

router.post(
    "/reviews/:reviewId/action",
    allowRoles("admin"),
    writeLimiter,
    reviewController.moderate
);

module.exports = router;
