"use strict";

const {
    validateId,
    validBody,
    validatePage
} = require("./storyReadingValidator");

function invalid() {
    const error = new Error("Invalid literary input");
    error.code = "INVALID_PUBLICATION_INPUT";
    throw error;
}

function text(value, max, required = true) {
    if (!required && (value === null || value === undefined)) {
        return null;
    }

    if (typeof value !== "string") {
        invalid();
    }

    const result = value.trim();

    if (
        !result ||
        result.length > max ||
        /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/.test(result)
    ) {
        invalid();
    }

    return result;
}

function validatePost(input) {
    if (!validBody(input, [
        "section",
        "categoryId",
        "title",
        "content",
        "visibility"
    ])) {
        invalid();
    }

    const section = input.section;
    const visibility = input.visibility ?? "public";

    if (!["writer", "community"].includes(section)) {
        invalid();
    }

    if (!["public", "followers", "private"].includes(visibility)) {
        invalid();
    }

    const categoryId = input.categoryId ?? null;

    if (categoryId !== null && !validateId(categoryId)) {
        invalid();
    }

    return {
        section,
        categoryId,
        title: text(input.title, 200, section === "writer"),
        content: text(input.content, 20000),
        visibility
    };
}

function validateFeed(query = {}) {
    if (!validBody(query, [
        "section",
        "categoryId",
        "page"
    ])) {
        invalid();
    }

    const section = query.section ?? null;
    const categoryId = query.categoryId ?? null;
    const page = validatePage(query.page);

    if (
        section !== null &&
        !["writer", "community", "gallery"].includes(section)
    ) {
        invalid();
    }

    if (categoryId !== null && !validateId(categoryId)) {
        invalid();
    }

    if (!page) {
        invalid();
    }

    return { section, categoryId, page };
}

module.exports = {
    validatePost,
    validateFeed,
    text,
    invalid
};
