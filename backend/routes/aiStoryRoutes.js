"use strict";

const express = require("express");
const { rateLimit } = require("express-rate-limit");

const controller = require(
    "../controllers/aiStoryController"
);

const { authenticate } = require(
    "../middleware/authMiddleware"
);

const router = express.Router();

const generationLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: {
        message: "Too many AI requests. Try again later."
    }
});

const previewLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 60,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: {
        message: "Too many preview requests."
    }
});

router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
});

router.use(authenticate);

router.use("/reading", require("./storyReadingRoutes"));

router.use("/library", require("./storyLibraryRoutes"));

router.use("/reviews", require("./storyReviewRoutes"));

router.use("/publications", require("./storyPublicationRoutes"));

router.use("/public", require("./storyPublicRoutes"));

router.use("/discovery", require("./storyDiscoveryRoutes"));
router.use("/curation", require("./storyCurationRoutes"));

router.use("/moderation", require("./storyModerationRoutes"));

router.post(
    "/stories/preview",
    previewLimiter,
    controller.preview
);

router.post(
    "/stories/generate",
    generationLimiter,
    controller.generate
);

router.post(
    "/stories/continue",
    generationLimiter,
    controller.continueChapter
);

router.get("/credits", controller.credits);

router.get(
    "/requests/:id",
    controller.requestStatus
);

router.get("/stories", controller.stories);

router.get(
    "/stories/:id/chapters/:chapterId",
    controller.chapter
);

router.get("/stories/:id", controller.story);

module.exports = router;
