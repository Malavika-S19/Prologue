"use strict";

const express = require("express");
const { rateLimit } = require("express-rate-limit");

const controller = require(
    "../controllers/storyReadingController"
);

const router = express.Router();

const readingWriteLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 300,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: {
        message: "Too many reading updates. Try again later."
    }
});

router.post(
    "/start",
    readingWriteLimiter,
    controller.start
);

router.put(
    "/progress",
    readingWriteLimiter,
    controller.progress
);

router.post(
    "/finish",
    readingWriteLimiter,
    controller.finish
);

router.get("/current", controller.current);

router.get("/completed", controller.completed);

router.get("/history", controller.history);

router.get("/resume/:storyId", controller.resume);

module.exports = router;
