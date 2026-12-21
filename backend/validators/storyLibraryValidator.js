"use strict";

const {
    validateId,
    validatePage,
    validBody
} = require("./storyReadingValidator");

function normalizeText(value, maxLength) {
    if (typeof value !== "string") {
        return null;
    }

    const text = value.normalize("NFC").trim();

    if (
        Array.from(text).length > maxLength ||
        /[\u0000-\u001F\u007F]/.test(text)
    ) {
        return null;
    }

    return text;
}

function validateCollection(body) {
    if (!validBody(body, ["name", "description"])) {
        return null;
    }

    const name = normalizeText(body.name, 100);

    if (!name) {
        return null;
    }

    let description = null;

    if (
        body.description !== undefined &&
        body.description !== null
    ) {
        description = normalizeText(
            body.description, 500
        );

        if (description === null) {
            return null;
        }

        description = description || null;
    }

    return { name, description };
}

module.exports = {
    validateId,
    validatePage,
    validBody,
    validateCollection
};
