"use strict";

const queries = require("../models/aiStoryQueryModel");

const {
    createStoryPreview
} = require("../services/ai/storyRequestIdentity");

const {
    generateStory,
    continueStory
} = require("../services/ai/storyGenerationService");

const errorResponses = {
    INVALID_USER_ID: [400, "Invalid identifier."],
    INVALID_IDEMPOTENCY_KEY: [400, "Invalid request key."],
    INVALID_STORY_INPUT: [400, "Invalid story preferences."],
    UNRESOLVED_STORY_PREFERENCES: [
        400, "Confirm story preferences first."
    ],
    AI_IDEMPOTENCY_CONFLICT: [
        409, "Request key already used for another operation."
    ],
    AI_GENERATION_IN_PROGRESS: [
        409, "Another generation is in progress."
    ],
    INSUFFICIENT_AI_CREDITS: [
        429, "Insufficient daily AI credits."
    ],
    AI_USER_INELIGIBLE: [
        403, "Your account cannot generate stories."
    ],
    STORY_CHOICE_NOT_FOUND: [
        404, "Story choice not found."
    ],
    STORY_ALREADY_ENDED: [
        409, "This story path has already ended."
    ],
    AI_GENERATION_DISABLED: [
        503, "AI generation is temporarily unavailable."
    ],
    AI_PROCESSING_RECONCILIATION_REQUIRED: [
        503, "Generation status requires verification."
    ],
    AI_SETTLEMENT_RECONCILIATION_REQUIRED: [
        503, "Generation status requires verification."
    ],
    AI_PROVIDER_LOGGING_RECONCILIATION_REQUIRED: [
        503, "Generation status requires verification."
    ]
};

function handleError(error, res, next) {
    const mapped = Object.hasOwn(
        errorResponses,
        error.code
    ) ? errorResponses[error.code] : null;

    if (mapped) {
        return res.status(mapped[0]).json({
            code: error.code,
            message: mapped[1],
            ...(error.requestId
                ? { requestId: error.requestId }
                : {})
        });
    }

    return next(error);
}

function endpoint(handler) {
    return async (req, res, next) => {
        try {
            await handler(req, res);
        } catch (error) {
            return handleError(error, res, next);
        }
    };
}

function sendGenerationResult(res, result) {
    if (result.status === "succeeded") {
        return res.status(
            result.duplicate ? 200 : 201
        ).json(result);
    }

    if (["reserved", "processing"].includes(result.status)) {
        return res.status(202).json(result);
    }

    const statuses = {
        PROVIDER_TIMEOUT: 504,
        RATE_LIMITED: 503,
        SAFETY_REFUSAL: 422,
        INVALID_AI_RESPONSE: 502,
        PROVIDER_FAILED: 502,
        RESERVATION_EXPIRED: 409,
        USER_INELIGIBLE: 403,
        GENERATION_CANCELLED: 409
    };

    const status = Object.hasOwn(
        statuses,
        result.failureCode
    ) ? statuses[result.failureCode] : 409;

    return res.status(status).json(result);
}

function validBody(body, allowed) {
    return body &&
        typeof body === "object" &&
        !Array.isArray(body) &&
        Object.keys(body).every(
            key => allowed.includes(key)
        );
}

const preview = endpoint(async (req, res) => {
    let result;

    try {
        result = createStoryPreview(req.body);
    } catch {
        return res.status(400).json({
            message: "Invalid story preferences."
        });
    }

    res.json(result);
});

const generate = endpoint(async (req, res) => {
    if (!validBody(req.body, [
        "input", "idempotencyKey"
    ])) {
        return res.status(400).json({
            message: "Invalid generation request."
        });
    }

    // Validate preferences before reserving credits.
    try {
        require("../services/ai/storyRequestIdentity")
            .createStoryRequestIdentity(
                req.body.input,
                req.body.idempotencyKey
            );
    } catch {
        return res.status(400).json({
            message: "Invalid preferences or request key."
        });
    }

    const result = await generateStory({
        userId: req.user.id,
        input: req.body.input,
        idempotencyKey: req.body.idempotencyKey
    });

    return sendGenerationResult(res, result);
});

const continueChapter = endpoint(async (req, res) => {
    if (!validBody(req.body, [
        "storyId",
        "chapterId",
        "choiceId",
        "idempotencyKey"
    ])) {
        return res.status(400).json({
            message: "Invalid continuation request."
        });
    }

    const result = await continueStory({
        userId: req.user.id,
        storyId: req.body.storyId,
        chapterId: req.body.chapterId,
        choiceId: req.body.choiceId,
        idempotencyKey: req.body.idempotencyKey
    });

    return sendGenerationResult(res, result);
});

const credits = endpoint(async (req, res) => {
    res.json(await queries.getCredits(req.user.id));
});

const requestStatus = endpoint(async (req, res) => {
    const result = await queries.getRequestStatus(
        req.user.id,
        req.params.id
    );

    if (!result) {
        return res.status(404).json({
            message: "Generation request not found."
        });
    }

    res.json(result);
});

const stories = endpoint(async (req, res) => {
    const rawPage = req.query.page ?? "1";

    if (
        typeof rawPage !== "string" ||
        !/^[1-9][0-9]{0,3}$/.test(rawPage)
    ) {
        return res.status(400).json({
            message: "Invalid page number."
        });
    }

    res.json(await queries.listStories(
        req.user.id,
        Number(rawPage)
    ));
});

const story = endpoint(async (req, res) => {
    const result = await queries.getStory(
        req.user.id,
        req.params.id
    );

    if (!result) {
        return res.status(404).json({
            message: "Story not found."
        });
    }

    res.json(result);
});

const chapter = endpoint(async (req, res) => {
    const result = await queries.getChapter(
        req.user.id,
        req.params.id,
        req.params.chapterId
    );

    if (!result) {
        return res.status(404).json({
            message: "Chapter not found."
        });
    }

    res.json(result);
});

module.exports = {
    preview,
    generate,
    continueChapter,
    credits,
    requestStatus,
    stories,
    story,
    chapter
};
