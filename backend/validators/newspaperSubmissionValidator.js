"use strict";

const categories = Object.freeze([
    "poetry",
    "short_story",
    "essay",
    "creative_writing",
    "book_review"
]);

function invalid() {
    throw Object.assign(
        new Error("Invalid newspaper submission"),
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

function text(value, max) {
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

function validateSubmission(body) {
    object(body, [
        "title",
        "content",
        "category"
    ]);

    if (!categories.includes(body.category)) {
        invalid();
    }

    return {
        title: text(body.title, 200),
        content: text(body.content, 15000),
        category: body.category
    };
}

function validateReview(body) {
    object(body, [
        "status",
        "reviewNote"
    ]);

    if (!["approved", "rejected"].includes(body.status)) {
        invalid();
    }

    let reviewNote = null;

    if (body.reviewNote !== undefined &&
        body.reviewNote !== null) {
        reviewNote = text(body.reviewNote, 1000);
    }

    if (body.status === "rejected" && !reviewNote) {
        invalid();
    }

    return {
        status: body.status,
        reviewNote
    };
}

function validateStatus(value) {
    if (value === undefined) {
        return null;
    }

    if (!["pending", "approved", "rejected"].includes(value)) {
        invalid();
    }

    return value;
}

function validatePlacement(body) {
    object(body, ["displayOrder"]);

    const displayOrder = body.displayOrder ?? 0;

    if (
        !Number.isInteger(displayOrder) ||
        displayOrder < 0 ||
        displayOrder > 100000
    ) {
        invalid();
    }

    return { displayOrder };
}

module.exports = {
    categories,
    validateSubmission,
    validateReview,
    validateStatus,
    validatePlacement
};
