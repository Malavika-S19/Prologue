"use strict";

const categories = Object.freeze([
    "book_review",
    "author_interview",
    "literary_news",
    "reading_recommendation",
    "poetry",
    "short_story",
    "essay",
    "creative_writing",
    "announcement"
]);

function invalid() {
    throw Object.assign(
        new Error("Invalid newspaper input"),
        { code: "INVALID_NEWSPAPER_INPUT" }
    );
}

function object(value, allowed) {
    if (
        !value ||
        typeof value !== "object" ||
        Array.isArray(value) ||
        Object.keys(value).some(key => !allowed.includes(key))
    ) {
        invalid();
    }
}

function text(value, max, optional = false) {
    if (optional && (value === undefined || value === null)) {
        return null;
    }

    if (
        typeof value !== "string" ||
        !value.trim() ||
        value.length > max ||
        /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/.test(value)
    ) {
        invalid();
    }

    return value.trim();
}

function date(value) {
    if (
        typeof value !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
        Number(value.slice(0, 4)) < 1000
    ) {
        invalid();
    }

    const parsed = new Date(value + "T00:00:00Z");

    if (
        !Number.isFinite(parsed.getTime()) ||
        parsed.toISOString().slice(0, 10) !== value
    ) {
        invalid();
    }

    return value;
}

function validateIssue(body) {
    object(body, [
        "title",
        "issueDate",
        "editorsNote"
    ]);

    return {
        title: text(body.title, 200),
        issueDate: date(body.issueDate),
        editorsNote: text(body.editorsNote, 10000, true)
    };
}

function validateArticle(body) {
    object(body, [
        "title",
        "content",
        "category",
        "authorName",
        "displayOrder"
    ]);

    if (!categories.includes(body.category)) {
        invalid();
    }

    const displayOrder = body.displayOrder ?? 0;

    if (
        !Number.isInteger(displayOrder) ||
        displayOrder < 0 ||
        displayOrder > 100000
    ) {
        invalid();
    }

    return {
        title: text(body.title, 200),
        content: text(body.content, 15000),
        category: body.category,
        authorName: text(body.authorName, 200),
        displayOrder
    };
}

function validatePage(value = "1") {
    if (
        typeof value !== "string" ||
        !/^[1-9]\d{0,3}$/.test(value)
    ) {
        invalid();
    }

    return Number(value);
}

module.exports = {
    categories,
    validateIssue,
    validateArticle,
    validatePage
};
