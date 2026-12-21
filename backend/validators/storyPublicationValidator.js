"use strict";

const {
    validateId,
    validatePage,
    validBody
} = require("./storyReadingValidator");

const MODERATOR_ACTIONS = Object.freeze([
    "recommend_approval",
    "recommend_rejection",
    "recommend_hide",
    "recommend_restore"
]);

const ADMIN_ACTIONS = Object.freeze([
    "approve",
    "reject",
    "hide",
    "restore"
]);

const REPORT_CATEGORIES = Object.freeze([
    "inappropriate_content",
    "harassment",
    "copyright",
    "spam",
    "privacy_violation",
    "other"
]);

function normalizeText(value, maxLength) {
    if (typeof value !== "string") {
        return null;
    }

    const text = value.normalize("NFC").trim();

    if (
        !text ||
        Array.from(text).length > maxLength ||
        /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u.test(text)
    ) {
        return null;
    }

    return text;
}

function validateSubmission(input) {
    if (!validBody(input, [
        "allowReaderBranching",
        "allowContributions"
    ])) {
        return null;
    }

    const allowReaderBranching =
        input.allowReaderBranching === undefined
            ? false
            : input.allowReaderBranching;

    const allowContributions =
        input.allowContributions === undefined
            ? false
            : input.allowContributions;

    if (
        typeof allowReaderBranching !== "boolean" ||
        typeof allowContributions !== "boolean"
    ) {
        return null;
    }

    return {
        allowReaderBranching,
        allowContributions
    };
}

function validateModeration(input, role) {
    if (!validBody(input, ["action", "reason"])) {
        return null;
    }

    const allowed = role === "admin"
        ? [...ADMIN_ACTIONS, ...MODERATOR_ACTIONS]
        : role === "moderator"
            ? MODERATOR_ACTIONS
            : [];

    if (!allowed.includes(input.action)) {
        return null;
    }

    const reason = normalizeText(input.reason, 1000);

    if (!reason) {
        return null;
    }

    return {
        action: input.action,
        reason
    };
}

function validateReport(input) {
    if (!validBody(input, [
        "category",
        "description"
    ])) {
        return null;
    }

    if (!REPORT_CATEGORIES.includes(input.category)) {
        return null;
    }

    let description = null;

    if (
        input.description !== undefined &&
        input.description !== null
    ) {
        if (typeof input.description !== "string") {
            return null;
        }

        if (input.description.trim()) {
            description = normalizeText(
                input.description, 2000
            );

            if (!description) {
                return null;
            }
        }
    }

    return {
        category: input.category,
        description
    };
}

function validateReportResolution(input) {
    if (!validBody(input, ["status", "reason"])) {
        return null;
    }

    if (!["resolved", "dismissed"].includes(
        input.status
    )) {
        return null;
    }

    const reason = normalizeText(input.reason, 1000);

    if (!reason) {
        return null;
    }

    return {
        status: input.status,
        reason
    };
}

function validateContribution(input) {
    if (!validBody(input, [
        "parentSnapshotId",
        "contributionType",
        "title",
        "content"
    ])) {
        return null;
    }

    if (!validateId(input.parentSnapshotId)) {
        return null;
    }

    if (![
        "continuation",
        "alternative_ending"
    ].includes(input.contributionType)) {
        return null;
    }

    const title = normalizeText(input.title, 200);
    const content = normalizeText(input.content, 50000);

    if (!title || !content) {
        return null;
    }

    return {
        parentSnapshotId: input.parentSnapshotId,
        contributionType: input.contributionType,
        title,
        content
    };
}

function validatePublicationFilters(query) {
    if (!validBody(query, ["page", "status"])) {
        return null;
    }

    const page = validatePage(query.page);

    if (page === null) {
        return null;
    }

    const status = query.status === undefined
        ? null
        : query.status;

    if (
        status !== null &&
        ![
            "pending_review",
            "published",
            "rejected",
            "superseded",
            "unpublished",
            "hidden",
            "withdrawn"
        ].includes(status)
    ) {
        return null;
    }

    return { page, status };
}

module.exports = {
    validateId,
    validatePage,
    normalizeText,
    validateSubmission,
    validateModeration,
    validateReport,
    validateReportResolution,
    validateContribution,
    validatePublicationFilters
};
