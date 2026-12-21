"use strict";

const stories = require("../models/storyPublicQueryModel");

const reading = require("../models/storyPublicReadingModel");

const readingQueries = require(
    "../models/storyPublicReadingQueryModel"
);

const branches = require(
    "../models/storyReaderBranchModel"
);

const contributions = require(
    "../models/storyContributionModel"
);

const contributionQueries = require(
    "../models/storyContributionQueryModel"
);

const contributionReview = require(
    "../models/storyContributionReviewModel"
);

const reports = require("../models/storyReportModel");

const {
    endpoint
} = require("./storyPublicationEndpoint");

const {
    validBody
} = require("../validators/storyReadingValidator");

function requireBody(body, fields) {
    if (!validBody(body, fields)) {
        const error = new Error("Invalid request input");
        error.code = "INVALID_PUBLICATION_INPUT";
        throw error;
    }
}

const list = endpoint(async (req, res) => {
    res.json(await stories.listPublicStories(req.query));
});

const story = endpoint(async (req, res) => {
    res.json(await stories.getPublicStory(
        req.params.storyId
    ));
});

const chapter = endpoint(async (req, res) => {
    res.json(await stories.getPublicChapter(
        req.params.publicationId,
        req.params.snapshotId
    ));
});

const startReading = endpoint(async (req, res) => {
    requireBody(req.body, [
        "publicationId",
        "snapshotId"
    ]);

    res.json(await reading.startPublicReading({
        userId: req.user.id,
        publicationId: req.body.publicationId,
        snapshotId: req.body.snapshotId
    }));
});

const saveProgress = endpoint(async (req, res) => {
    requireBody(req.body, [
        "sessionId",
        "position"
    ]);

    res.json(await reading.savePublicReading({
        userId: req.user.id,
        sessionId: req.body.sessionId,
        position: req.body.position,
        finish: false
    }));
});

const finishReading = endpoint(async (req, res) => {
    requireBody(req.body, [
        "sessionId",
        "position"
    ]);

    res.json(await reading.savePublicReading({
        userId: req.user.id,
        sessionId: req.body.sessionId,
        position: req.body.position,
        finish: true
    }));
});

const currentReading = endpoint(async (req, res) => {
    res.json(await readingQueries.listPublicReadingStories(
        req.user.id,
        false,
        (req.query.page === undefined ? 1 : (typeof req.query.page === "string" && /^[1-9][0-9]{0,3}$/.test(req.query.page) ? Number(req.query.page) : NaN))
    ));
});

const completedReading = endpoint(async (req, res) => {
    res.json(await readingQueries.listPublicReadingStories(
        req.user.id,
        true,
        (req.query.page === undefined ? 1 : (typeof req.query.page === "string" && /^[1-9][0-9]{0,3}$/.test(req.query.page) ? Number(req.query.page) : NaN))
    ));
});

const readingHistory = endpoint(async (req, res) => {
    res.json(await readingQueries.listPublicReadingHistory(
        req.user.id,
        (req.query.page === undefined ? 1 : (typeof req.query.page === "string" && /^[1-9][0-9]{0,3}$/.test(req.query.page) ? Number(req.query.page) : NaN))
    ));
});

const resumeReading = endpoint(async (req, res) => {
    res.json(await readingQueries.getPublicResumePosition(
        req.user.id,
        req.params.publicationId
    ));
});

const createBranch = endpoint(async (req, res) => {
    requireBody(req.body, ["snapshotId"]);

    res.status(201).json(
        await branches.createReaderBranch(
            req.user.id,
            req.params.publicationId,
            req.body.snapshotId
        )
    );
});

const submitContribution = endpoint(async (req, res) => {
    res.status(201).json(
        await contributions.submitContribution(
            req.user.id,
            req.params.publicationId,
            req.body
        )
    );
});

const withdrawContribution = endpoint(async (req, res) => {
    res.json(await contributions.withdrawContribution(
        req.user.id,
        req.params.contributionId
    ));
});

const myContributions = endpoint(async (req, res) => {
    res.json(await contributionQueries.listMyContributions(
        req.user.id,
        (req.query.page === undefined ? 1 : (typeof req.query.page === "string" && /^[1-9][0-9]{0,3}$/.test(req.query.page) ? Number(req.query.page) : NaN))
    ));
});

const receivedContributions = endpoint(async (req, res) => {
    res.json(
        await contributionQueries.listReceivedContributions(
            req.user.id,
            req.params.storyId,
            (req.query.page === undefined ? 1 : (typeof req.query.page === "string" && /^[1-9][0-9]{0,3}$/.test(req.query.page) ? Number(req.query.page) : NaN))
        )
    );
});

const reviewContribution = endpoint(async (req, res) => {
    res.json(await contributionReview.reviewContribution(
        req.user.id,
        req.params.storyId,
        req.params.contributionId,
        req.body
    ));
});

const submitReport = endpoint(async (req, res) => {
    res.status(201).json(await reports.submitReport(
        req.user.id,
        req.params.publicationId,
        req.body
    ));
});

module.exports = {
    list,
    story,
    chapter,
    startReading,
    saveProgress,
    finishReading,
    currentReading,
    completedReading,
    readingHistory,
    resumeReading,
    createBranch,
    submitContribution,
    withdrawContribution,
    myContributions,
    receivedContributions,
    reviewContribution,
    submitReport
};
