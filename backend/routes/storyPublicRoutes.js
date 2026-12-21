"use strict";

const express = require("express");
const { rateLimit } = require("express-rate-limit");

const controller = require(
    "../controllers/storyPublicController"
);

const router = express.Router();

const writeLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 60,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: {
        message: "Too many story requests."
    }
});

const readingLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 300,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: {
        message: "Too many reading updates."
    }
});

const branchLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: {
        message: "Too many branch requests."
    }
});

router.get("/stories", controller.list);

router.get(
    "/stories/:storyId",
    controller.story
);

router.get(
    "/publications/:publicationId/chapters/:snapshotId",
    controller.chapter
);

router.post(
    "/reading/start",
    readingLimiter,
    controller.startReading
);

router.put(
    "/reading/progress",
    readingLimiter,
    controller.saveProgress
);

router.post(
    "/reading/finish",
    readingLimiter,
    controller.finishReading
);

router.get(
    "/reading/current",
    controller.currentReading
);

router.get(
    "/reading/completed",
    controller.completedReading
);

router.get(
    "/reading/history",
    controller.readingHistory
);

router.get(
    "/reading/resume/:publicationId",
    controller.resumeReading
);

router.post(
    "/publications/:publicationId/branch",
    branchLimiter,
    controller.createBranch
);

router.post(
    "/publications/:publicationId/contributions",
    writeLimiter,
    controller.submitContribution
);

router.get(
    "/contributions/mine",
    controller.myContributions
);

router.post(
    "/contributions/:contributionId/withdraw",
    writeLimiter,
    controller.withdrawContribution
);

router.get(
    "/stories/:storyId/contributions",
    controller.receivedContributions
);

router.post(
    "/stories/:storyId/contributions/:contributionId/review",
    writeLimiter,
    controller.reviewContribution
);

router.post(
    "/publications/:publicationId/reports",
    writeLimiter,
    controller.submitReport
);

module.exports = router;
