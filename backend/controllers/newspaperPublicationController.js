"use strict";

const publication = require("../models/newspaperPublicationModel");
const publicModel = require("../models/newspaperPublicModel");

const {
    endpoint
} = require("./newspaperController");

const schedule = endpoint(async (req, res) => {
    res.json(await publication.scheduleIssue(
        req.user.id,
        req.params.id,
        req.body
    ));
});

const cancelSchedule = endpoint(async (req, res) => {
    res.json(await publication.cancelSchedule(
        req.user.id,
        req.params.id
    ));
});

const publish = endpoint(async (req, res) => {
    res.json(await publication.publishIssue(
        req.user.id,
        req.params.id
    ));
});

const archive = endpoint(async (req, res) => {
    res.json(await publication.archiveIssue(
        req.user.id,
        req.params.id
    ));
});

const listPublicIssues = endpoint(async (req, res) => {
    res.json(await publicModel.listIssues(
        req.query.page,
        req.query.status
    ));
});

const latestIssue = endpoint(async (req, res) => {
    res.json(await publicModel.getLatestIssue());
});

const publicIssue = endpoint(async (req, res) => {
    res.json(await publicModel.getIssue(
        req.params.id,
        req.query.page
    ));
});

const publicArticle = endpoint(async (req, res) => {
    res.json(await publicModel.getArticle(
        req.params.id
    ));
});

module.exports = {
    schedule,
    cancelSchedule,
    publish,
    archive,
    listPublicIssues,
    latestIssue,
    publicIssue,
    publicArticle
};
