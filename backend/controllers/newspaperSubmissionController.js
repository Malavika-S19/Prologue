"use strict";

const model = require("../models/newspaperSubmissionModel");

const {
    endpoint
} = require("./newspaperController");

const createSubmission = endpoint(async (req, res) => {
    res.status(201).json(await model.createSubmission(
        req.user.id,
        req.body
    ));
});

const listMine = endpoint(async (req, res) => {
    res.json(await model.listSubmissions({
        userId: req.user.id,
        pageInput: req.query.page,
        statusInput: req.query.status
    }));
});

const getMine = endpoint(async (req, res) => {
    res.json(await model.getSubmission(
        req.params.id,
        req.user.id
    ));
});

const listAll = endpoint(async (req, res) => {
    res.json(await model.listSubmissions({
        pageInput: req.query.page,
        statusInput: req.query.status
    }));
});

const getSubmission = endpoint(async (req, res) => {
    res.json(await model.getSubmission(
        req.params.id
    ));
});

const reviewSubmission = endpoint(async (req, res) => {
    res.json(await model.reviewSubmission(
        req.user.id,
        req.params.id,
        req.body
    ));
});

const includeSubmission = endpoint(async (req, res) => {
    res.status(201).json(await model.includeSubmission(
        req.user.id,
        req.params.id,
        req.params.submissionId,
        req.body
    ));
});

module.exports = {
    createSubmission,
    listMine,
    getMine,
    listAll,
    getSubmission,
    reviewSubmission,
    includeSubmission
};
