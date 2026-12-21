"use strict";

const {
    validateStoryInput
} = require("./storyInputValidator");

const {
    INTERACTIVE_RULES
} = require("./storyGenerationRules");

const MAX_RESPONSE_LENGTH = 50000;

const REQUIRED_FIELDS = Object.freeze([
    "title",
    "description",
    "chapterTitle",
    "content",
    "contextSummary",
    "language",
    "length",
    "choices"
]);

const FIELD_LIMITS = Object.freeze({
    title: 200,
    description: 5000,
    chapterTitle: 200,
    content: 50000,
    contextSummary: 5000,
    choice: 1000
});

class StoryResponseError extends Error {
    constructor(code) {
        super(code);
        this.name = "StoryResponseError";
        this.code = code;
    }
}

function validateText(value, maxLength, code) {
    if (
        typeof value !== "string" ||
        value.length > maxLength
    ) {
        throw new StoryResponseError(code);
    }

    const normalized = value.trim().normalize("NFC");

    if (
        !normalized ||
        normalized.length > maxLength ||
        /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u.test(normalized)
    ) {
        throw new StoryResponseError(code);
    }

    return normalized;
}

function parseStoryResponse(rawResponse) {
    if (
        typeof rawResponse !== "string" ||
        !rawResponse.trim() ||
        rawResponse.length > MAX_RESPONSE_LENGTH
    ) {
        throw new StoryResponseError(
            "INVALID_RESPONSE_SIZE"
        );
    }

    let parsed;

    try {
        parsed = JSON.parse(rawResponse);
    } catch {
        throw new StoryResponseError(
            "INVALID_STORY_JSON"
        );
    }

    if (
        !parsed ||
        typeof parsed !== "object" ||
        Array.isArray(parsed)
    ) {
        throw new StoryResponseError(
            "INVALID_STORY_OBJECT"
        );
    }

    for (const field of REQUIRED_FIELDS) {
        if (!Object.hasOwn(parsed, field)) {
            throw new StoryResponseError(
                "MISSING_STORY_FIELD"
            );
        }
    }

    for (const field of Object.keys(parsed)) {
        if (!REQUIRED_FIELDS.includes(field)) {
            throw new StoryResponseError(
                "UNEXPECTED_RESPONSE_FIELD"
            );
        }
    }

    return parsed;
}

function validateChoices(choices, interactive) {
    const expectedCount = interactive
        ? INTERACTIVE_RULES.choicesPerChapter
        : 0;

    if (
        !Array.isArray(choices) ||
        choices.length !== expectedCount
    ) {
        throw new StoryResponseError(
            "INVALID_STORY_CHOICES"
        );
    }

    const normalized = choices.map(choice =>
        validateText(
            choice,
            FIELD_LIMITS.choice,
            "INVALID_CHOICE_TEXT"
        )
    );

    const uniqueChoices = new Set(
        normalized.map(choice =>
            choice
                .toLowerCase()
                .replace(/\s+/gu, " ")
        )
    );

    if (uniqueChoices.size !== normalized.length) {
        throw new StoryResponseError(
            "DUPLICATE_STORY_CHOICES"
        );
    }

    return Object.freeze(normalized);
}

function validateStoryResponse(rawResponse, preferences) {
    if (
        !preferences ||
        typeof preferences !== "object" ||
        Array.isArray(preferences) ||
        typeof preferences.genre !== "string" ||
        typeof preferences.mood !== "string" ||
        typeof preferences.length !== "string" ||
        typeof preferences.language !== "string" ||
        typeof preferences.storyType !== "string"
    ) {
        throw new StoryResponseError(
            "INVALID_EXPECTED_PREFERENCES"
        );
    }

    // Validate resolved preferences without randomizing again.
    const expected = validateStoryInput({
        storyType: preferences.storyType,
        genre: preferences.genre,
        mood: preferences.mood,
        length: preferences.length,
        language: preferences.language,
        title: preferences.title,
        customPrompt: preferences.customPrompt,
        surpriseMe: false
    });

    if (
        preferences.operation !== undefined &&
        preferences.operation !== expected.operation
    ) {
        throw new StoryResponseError(
            "INVALID_EXPECTED_OPERATION"
        );
    }

    const parsed = parseStoryResponse(rawResponse);

    if (parsed.language !== expected.language) {
        throw new StoryResponseError(
            "STORY_LANGUAGE_MISMATCH"
        );
    }

    if (parsed.length !== expected.length) {
        throw new StoryResponseError(
            "STORY_LENGTH_MISMATCH"
        );
    }

    const generatedTitle = validateText(
        parsed.title,
        FIELD_LIMITS.title,
        "INVALID_GENERATED_TITLE"
    );

    const story = {
        title: expected.title
            ? validateText(
                expected.title,
                FIELD_LIMITS.title,
                "INVALID_REQUESTED_TITLE"
            )
            : generatedTitle,

        description: validateText(
            parsed.description,
            FIELD_LIMITS.description,
            "INVALID_STORY_DESCRIPTION"
        ),

        chapterTitle: validateText(
            parsed.chapterTitle,
            FIELD_LIMITS.chapterTitle,
            "INVALID_CHAPTER_TITLE"
        ),

        content: validateText(
            parsed.content,
            FIELD_LIMITS.content,
            "INVALID_STORY_CONTENT"
        ),

        contextSummary: validateText(
            parsed.contextSummary,
            FIELD_LIMITS.contextSummary,
            "INVALID_CONTEXT_SUMMARY"
        ),

        language: expected.language,
        length: expected.length,

        choices: validateChoices(
            parsed.choices,
            expected.storyType === "interactive"
        )
    };

    return Object.freeze(story);
}

module.exports = {
    StoryResponseError,
    validateStoryResponse
};
