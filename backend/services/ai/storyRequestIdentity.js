"use strict";

const { createHash } = require("node:crypto");

const {
    validateStoryInput,
    StoryInputError
} = require("./storyInputValidator");

const {
    getCreditCost,
    validateRequestIdentity
} = require("./aiCreditRules");

const REQUEST_SCHEMA_VERSION = 1;

function createStoryPreview(input) {
    const preferences = validateStoryInput(input);

    return Object.freeze({
        preferences,
        creditCost: getCreditCost(
            preferences.operation
        )
    });
}

function normalizeConfirmedInput(input) {
    if (
        !input ||
        typeof input !== "object" ||
        Array.isArray(input)
    ) {
        throw new StoryInputError(
            "INVALID_STORY_INPUT"
        );
    }

    // Generation must never randomize preferences.
    for (const field of [
        "genre",
        "mood",
        "length"
    ]) {
        if (
            !Object.hasOwn(input, field) ||
            typeof input[field] !== "string" ||
            !input[field].trim()
        ) {
            throw new StoryInputError(
                "UNRESOLVED_STORY_PREFERENCES"
            );
        }
    }

    return validateStoryInput(input);
}

function createStoryRequestIdentity(
    input,
    idempotencyKey
) {
    const preferences =
        normalizeConfirmedInput(input);

    // Fixed field order produces a stable hash.
    const canonicalPayload = {
        version: REQUEST_SCHEMA_VERSION,
        operation: preferences.operation,
        storyType: preferences.storyType,
        genre: preferences.genre,
        mood: preferences.mood,
        length: preferences.length,
        language: preferences.language,
        title: preferences.title,
        customPrompt: preferences.customPrompt
    };

    const requestHash = createHash("sha256")
        .update(
            JSON.stringify(canonicalPayload),
            "utf8"
        )
        .digest("hex");

    validateRequestIdentity(
        idempotencyKey,
        requestHash
    );

    return Object.freeze({
        preferences,
        idempotencyKey,
        requestHash,
        operation: preferences.operation,
        creditCost: getCreditCost(
            preferences.operation
        )
    });
}

module.exports = {
    REQUEST_SCHEMA_VERSION,
    createStoryPreview,
    normalizeConfirmedInput,
    createStoryRequestIdentity
};
