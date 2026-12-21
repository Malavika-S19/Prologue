"use strict";

const moderation = require(
    "../models/storyModerationModel"
);

const queries = require(
    "../models/storyModerationQueryModel"
);

const reports = require(
    "../models/storyReportResolutionModel"
);

const reportQueries = require(
    "../models/storyReportQueryModel"
);

const {
    endpoint
} = require("./storyPublicationEndpoint");

const queue = endpoint(async (req, res) => {
    res.json(await queries.listModerationQueue(
        req.user.id,
        req.query
    ));
});

const publication = endpoint(async (req, res) => {
    res.json(await queries.getModerationPublication(
        req.user.id,
        req.params.publicationId
    ));
});

const chapter = endpoint(async (req, res) => {
    res.json(await queries.getModerationChapter(
        req.user.id,
        req.params.publicationId,
        req.params.snapshotId
    ));
});

const history = endpoint(async (req, res) => {
    res.json(await queries.listModerationHistory(
        req.user.id,
        req.params.publicationId,
        req.query.page === undefined ? 1 : (/^[1-9][0-9]{0,3}$/.test(String(req.query.page)) && typeof req.query.page === "string" ? Number(req.query.page) : NaN)
    ));
});

const moderate = endpoint(async (req, res) => {
    res.json(await moderation.moderatePublication(
        req.user.id,
        req.params.publicationId,
        req.body
    ));
});

const reportQueue = endpoint(async (req, res) => {
    res.json(await reportQueries.listReports(
        req.user.id,
        req.query
    ));
});

const beginReportReview = endpoint(async (req, res) => {
    res.json(await reports.beginReportReview(
        req.user.id,
        req.params.reportId
    ));
});

const resolveReport = endpoint(async (req, res) => {
    res.json(await reports.resolveReport(
        req.user.id,
        req.params.reportId,
        req.body
    ));
});

module.exports = {
    queue,
    publication,
    chapter,
    history,
    moderate,
    reportQueue,
    beginReportReview,
    resolveReport
};

