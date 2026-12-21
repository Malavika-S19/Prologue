"use strict";

const express = require("express");
const { rateLimit } = require("express-rate-limit");

const controller = require(
    "../controllers/storyPublicationController"
);

const router = express.Router();

const writeLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 60,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: {
        message: "Too many publication requests."
    }
});

router.get("/mine", controller.mine);

router.post(
    "/:storyId/submit",
    writeLimiter,
    controller.submit
);

router.post(
    "/:storyId/:publicationId/withdraw",
    writeLimiter,
    controller.withdraw
);

router.post(
    "/:storyId/unpublish",
    writeLimiter,
    controller.unpublish
);

module.exports = router;
