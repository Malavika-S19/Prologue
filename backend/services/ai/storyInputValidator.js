"use strict";

const { randomInt } = require("node:crypto");

const {
    STORY_TYPES,
    GENRES,
    MOODS,
    LANGUAGES,
    LENGTH_RULES,
    INPUT_LIMITS
} = require("./storyGenerationRules");

const ALLOWED_FIELDS = new Set([
    "storyType",
    "genre",
    "mood",
    "length",
    "language",
    "title",
    "customPrompt",
    "surpriseMe"
]);

class StoryInputError extends Error {
    constructor(code) {
        super(code);
        this.name = "StoryInputError";
        this.code = code;
    }
}

function normalizeOption(value, options, code) {
    if (typeof value !== "string") {
        throw new StoryInputError(code);
    }

    const normalized = value.trim().toLowerCase();

    if (!options.includes(normalized)) {
        throw new StoryInputError(code);
    }

    return normalized;
}

function optionalText(value, maxLength, code) {
    if (value === undefined || value === null) {
        return "";
    }

    if (
        typeof value !== "string" ||
        value.length > maxLength
    ) {
        throw new StoryInputError(code);
    }

    return value.trim().normalize("NFC");
}

function pickRandom(options) {
    return options[randomInt(options.length)];
}

function resolveOption(
    value,
    options,
    surpriseMe,
    code
) {
    if (value === undefined && surpriseMe) {
        return pickRandom(options);
    }

    return normalizeOption(value, options, code);
}

function validateStoryInput(input) {
    if (
        !input ||
        typeof input !== "object" ||
        Array.isArray(input)
    ) {
        throw new StoryInputError(
            "INVALID_STORY_INPUT"
        );
    }

    for (const key of Object.keys(input)) {
        if (!ALLOWED_FIELDS.has(key)) {
            throw new StoryInputError(
                "UNEXPECTED_STORY_FIELD"
            );
        }
    }

    const surpriseMe = input.surpriseMe ?? false;

    if (typeof surpriseMe !== "boolean") {
        throw new StoryInputError(
            "INVALID_SURPRISE_OPTION"
        );
    }

    const storyType = normalizeOption(
        input.storyType ?? "normal",
        STORY_TYPES,
        "INVALID_STORY_TYPE"
    );

    const genre = resolveOption(
        input.genre,
        GENRES,
        surpriseMe,
        "INVALID_STORY_GENRE"
    );

    const mood = resolveOption(
        input.mood,
        MOODS,
        surpriseMe,
        "INVALID_STORY_MOOD"
    );

    const length = resolveOption(
        input.length,
        Object.keys(LENGTH_RULES),
        surpriseMe,
        "INVALID_STORY_LENGTH"
    );

    const language = normalizeOption(
        input.language ?? "en",
        Object.keys(LANGUAGES),
        "INVALID_STORY_LANGUAGE"
    );

    const title = optionalText(
        input.title,
        INPUT_LIMITS.title,
        "INVALID_STORY_TITLE"
    );

    const customPrompt = optionalText(
        input.customPrompt,
        INPUT_LIMITS.customPrompt,
        "INVALID_CUSTOM_PROMPT"
    );

    const operation = storyType === "interactive"
        ? "interactive_start"
        : `normal_${length}`;

    return Object.freeze({
        storyType,
        genre,
        mood,
        length,
        language,
        title,
        customPrompt,
        surpriseMe,
        operation
    });
}

module.exports = {
    StoryInputError,
    validateStoryInput
};
