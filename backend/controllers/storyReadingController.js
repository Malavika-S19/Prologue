"use strict";

const {
    startReading,
    saveReading
} = require("../models/storyReadingModel");

const {
    listReadingStories,
    listReadingHistory,
    getResumePosition
} = require("../models/storyReadingQueryModel");

const {
    validateId,
    validatePosition,
    validatePage,
    validBody
} = require("../validators/storyReadingValidator");

const errorResponses = {
    INVALID_READING_INPUT: [
        400, "Invalid reading input."
    ],
    READING_USER_INELIGIBLE: [
        403, "Account is not eligible."
    ],
    READING_CHAPTER_NOT_FOUND: [
        404, "Story or chapter not found."
    ],
    READING_SESSION_NOT_FOUND: [
        404, "Reading session not found."
    ],
    READING_SESSION_CLOSED: [
        409, "Reading session is already closed."
    ],
    READING_PROGRESS_NOT_FOUND: [
        409, "Reading progress is unavailable."
    ]
};

function endpoint(handler) {
    return async (req, res, next) => {
        try {
            await handler(req, res);
        } catch (error) {
            const response = Object.hasOwn(
                errorResponses, error.code
            ) ? errorResponses[error.code] : null;

            if (response) {
                return res.status(response[0]).json({
                    message: response[1],
                    code: error.code
                });
            }

            next(error);
        }
    };
}

function invalid(res) {
    return res.status(400).json({
        message: "Invalid reading input.",
        code: "INVALID_READING_INPUT"
    });
}

const start = endpoint(async (req, res) => {
    if (
        !validBody(req.body, ["storyId", "chapterId"]) ||
        !validateId(req.body.storyId) ||
        !validateId(req.body.chapterId)
    ) {
        return invalid(res);
    }

    const result = await startReading({
        userId: req.user.id,
        storyId: req.body.storyId,
        chapterId: req.body.chapterId
    });

    res.status(result.resumed ? 200 : 201).json(result);
});

function saveHandler(finish) {
    return endpoint(async (req, res) => {
        if (
            !validBody(req.body, ["sessionId", "position"]) ||
            !validateId(req.body.sessionId) ||
            !validatePosition(req.body.position)
        ) {
            return invalid(res);
        }

        const result = await saveReading({
            userId: req.user.id,
            sessionId: req.body.sessionId,
            position: req.body.position,
            finish
        });

        res.status(200).json(result);
    });
}

const progress = saveHandler(false);
const finish = saveHandler(true);

function listHandler(completed) {
    return endpoint(async (req, res) => {
        const page = validatePage(req.query.page);

        if (page === null) {
            return invalid(res);
        }

        const result = await listReadingStories(
            req.user.id,
            completed,
            page
        );

        res.status(200).json(result);
    });
}

const current = listHandler(false);
const completed = listHandler(true);

const history = endpoint(async (req, res) => {
    const page = validatePage(req.query.page);

    if (page === null) {
        return invalid(res);
    }

    const result = await listReadingHistory(
        req.user.id,
        page
    );

    res.status(200).json(result);
});

const resume = endpoint(async (req, res) => {
    if (!validateId(req.params.storyId)) {
        return invalid(res);
    }

    const result = await getResumePosition(
        req.user.id,
        req.params.storyId
    );

    if (!result) {
        return res.status(404).json({
            message: "Reading progress not found."
        });
    }

    res.status(200).json(result);
});

module.exports = {
    start,
    progress,
    finish,
    current,
    completed,
    history,
    resume
};
