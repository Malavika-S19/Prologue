"use strict";

class ContinuationResponseError extends Error {
    constructor(code) {
        super(code);
        this.name = "ContinuationResponseError";
        this.code = code;
    }
}

function validateText(value, limit) {
    if (typeof value !== "string") {
        throw new ContinuationResponseError(
            "INVALID_CONTINUATION_TEXT"
        );
    }

    const text = value.trim().normalize("NFC");

    if (
        !text ||
        value.length > limit ||
        text.length > limit ||
        /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u.test(text)
    ) {
        throw new ContinuationResponseError(
            "INVALID_CONTINUATION_TEXT"
        );
    }

    return text;
}

function validateContinuationResponse(
    rawResponse,
    shouldEnd
) {
    if (
        typeof rawResponse !== "string" ||
        rawResponse.length > 50000 ||
        typeof shouldEnd !== "boolean"
    ) {
        throw new ContinuationResponseError(
            "INVALID_CONTINUATION_RESPONSE"
        );
    }

    let parsed;

    try {
        parsed = JSON.parse(rawResponse);
    } catch {
        throw new ContinuationResponseError(
            "INVALID_CONTINUATION_JSON"
        );
    }

    const fields = [
        "chapterTitle",
        "content",
        "contextSummary",
        "choices"
    ];

    if (
        !parsed ||
        typeof parsed !== "object" ||
        Array.isArray(parsed) ||
        Object.keys(parsed).length !== fields.length ||
        fields.some(field =>
            !Object.hasOwn(parsed, field)
        )
    ) {
        throw new ContinuationResponseError(
            "INVALID_CONTINUATION_FIELDS"
        );
    }

    if (
        !Array.isArray(parsed.choices) ||
        parsed.choices.length !== (shouldEnd ? 0 : 3)
    ) {
        throw new ContinuationResponseError(
            "INVALID_CONTINUATION_CHOICES"
        );
    }

    const choices = parsed.choices.map(
        choice => validateText(choice, 1000)
    );

    const unique = new Set(
        choices.map(choice =>
            choice.toLowerCase().replace(/\s+/gu, " ")
        )
    );

    if (unique.size !== choices.length) {
        throw new ContinuationResponseError(
            "DUPLICATE_CONTINUATION_CHOICES"
        );
    }

    return Object.freeze({
        chapterTitle: validateText(
            parsed.chapterTitle, 200
        ),
        content: validateText(
            parsed.content, 50000
        ),
        contextSummary: validateText(
            parsed.contextSummary, 5000
        ),
        isEnding: shouldEnd,
        choices: Object.freeze(choices)
    });
}

module.exports = {
    ContinuationResponseError,
    validateContinuationResponse
};
