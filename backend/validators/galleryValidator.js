"use strict";

const {
    validateId,
    validBody
} = require("./storyReadingValidator");

const {
    text,
    invalid
} = require("./literaryPostValidator");

function color(value) {
    if (value === undefined || value === null) {
        return null;
    }

    if (
        typeof value !== "string" ||
        !/^#[0-9a-fA-F]{6}$/.test(value)
    ) {
        invalid();
    }

    return value.toUpperCase();
}

function validateCard(input) {
    if (!validBody(input, [
        "categoryId",
        "content",
        "templateId",
        "caption",
        "attribution",
        "backgroundColor",
        "textColor",
        "fontFamily",
        "textAlignment",
        "visibility"
    ])) {
        invalid();
    }

    if (
        !validateId(input.categoryId) ||
        !validateId(input.templateId)
    ) {
        invalid();
    }

    const visibility = input.visibility ?? "public";
    const fontFamily = input.fontFamily ?? null;
    const textAlignment = input.textAlignment ?? "center";

    if (!["public", "followers", "private"].includes(visibility)) {
        invalid();
    }

    if (
        fontFamily !== null &&
        !["serif", "sans-serif", "monospace"].includes(fontFamily)
    ) {
        invalid();
    }

    if (!["left", "center", "right"].includes(textAlignment)) {
        invalid();
    }

    return {
        categoryId: input.categoryId,
        templateId: input.templateId,
        content: text(input.content, 3000),
        caption: text(input.caption, 1000, false),
        attribution: text(input.attribution, 200, false),
        backgroundColor: color(input.backgroundColor),
        textColor: color(input.textColor),
        fontFamily,
        textAlignment,
        visibility
    };
}

module.exports = { validateCard };
