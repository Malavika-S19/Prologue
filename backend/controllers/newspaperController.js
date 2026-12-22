"use strict";

const model = require("../models/newspaperAdminModel");

const errors = Object.freeze({
    INVALID_NEWSPAPER_INPUT: 400,
    INVALID_LIBRARY_INPUT: 400,
    NEWSPAPER_FORBIDDEN: 403,
    NEWSPAPER_ISSUE_NOT_FOUND: 404,
    NEWSPAPER_ARTICLE_NOT_FOUND: 404,
    NEWSPAPER_SUBMISSION_NOT_FOUND: 404,
    NEWSPAPER_RESOURCE_CONFLICT: 409,
    NEWSPAPER_INVALID_STATE: 409,
    NEWSPAPER_EMPTY_ISSUE: 409,
    INVALID_NEWSPAPER_MEDIA: 400,
    NEWSPAPER_MEDIA_NOT_FOUND: 404,
    STORAGE_NOT_CONFIGURED: 503,
    STORAGE_UPLOAD_FAILED: 502,
    STORAGE_DELETE_FAILED: 502,
    NEWSPAPER_SUBMISSION_PROTECTED: 409,
    ER_DUP_ENTRY: 409
});

function endpoint(handler) {
    return async (req, res, next) => {
        try {
            await handler(req, res);
        } catch (error) {
            if (Object.hasOwn(errors, error.code)) {
                const code = error.code === "ER_DUP_ENTRY"
                    ? "NEWSPAPER_RESOURCE_CONFLICT"
                    : error.code;

                return res.status(errors[error.code]).json({
                    code,
                    message: code
                        .toLowerCase()
                        .replaceAll("_", " ")
                });
            }

            next(error);
        }
    };
}

const listIssues = endpoint(async (req, res) => {
    res.json(await model.listIssues(req.query.page));
});

const getIssue = endpoint(async (req, res) => {
    res.json(await model.getIssue(
        req.params.id,
        req.query.page
    ));
});

const createIssue = endpoint(async (req, res) => {
    res.status(201).json(await model.createIssue(
        req.user.id,
        req.body
    ));
});

const updateIssue = endpoint(async (req, res) => {
    res.json(await model.updateIssue(
        req.user.id,
        req.params.id,
        req.body
    ));
});

const createArticle = endpoint(async (req, res) => {
    res.status(201).json(await model.createArticle(
        req.user.id,
        req.params.id,
        req.body
    ));
});

const updateArticle = endpoint(async (req, res) => {
    res.json(await model.updateArticle(
        req.user.id,
        req.params.id,
        req.body
    ));
});

const deleteArticle = endpoint(async (req, res) => {
    res.json(await model.deleteArticle(
        req.user.id,
        req.params.id
    ));
});

module.exports = {
    endpoint,
    listIssues,
    getIssue,
    createIssue,
    updateIssue,
    createArticle,
    updateArticle,
    deleteArticle
};
