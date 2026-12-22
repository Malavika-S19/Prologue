const {
    validateId
} = require("./membershipValidator");

const TYPES = Object.freeze([
    "membership_renewal",
    "membership_expiry",
    "event_reminder",
    "event_registration",
    "event_announcement"
]);

function invalid() {
    throw Object.assign(
        new Error("INVALID_NOTIFICATION_INPUT"),
        { code: "INVALID_NOTIFICATION_INPUT" }
    );
}

function validObject(input, keys) {
    if (
        !input ||
        typeof input !== "object" ||
        Array.isArray(input) ||
        Object.keys(input).some(key => !keys.includes(key))
    ) {
        invalid();
    }
}

function cleanText(value, max) {
    if (typeof value !== "string") invalid();

    const result = value.trim();

    if (
        !result ||
        result.length > max ||
        /[\x00-\x1F\x7F]/.test(result)
    ) {
        invalid();
    }

    return result;
}

function validateNotification(input) {
    validObject(input, [
        "userId",
        "type",
        "title",
        "message",
        "referenceId",
        "deduplicationKey"
    ]);

    validateId(input.userId);

    if (!TYPES.includes(input.type)) invalid();

    const referenceId = input.referenceId ?? null;

    if (referenceId !== null) {
        validateId(referenceId);
    }

    const deduplicationKey = cleanText(
        input.deduplicationKey,
        191
    );

    if (!/^[A-Za-z0-9:_-]+$/.test(deduplicationKey)) {
        invalid();
    }

    return {
        userId: input.userId,
        type: input.type,
        title: cleanText(input.title, 150),
        message: cleanText(input.message, 1000),
        referenceId,
        deduplicationKey
    };
}

function validateFilters(input = {}) {
    validObject(input, ["page", "status"]);

    const page = input.page === undefined
        ? "1"
        : input.page;

    const status = input.status === undefined
        ? "all"
        : input.status;

    if (
        typeof page !== "string" ||
        !/^[1-9][0-9]{0,3}$/.test(page)
    ) {
        invalid();
    }

    if (!["all", "read", "unread"].includes(status)) {
        invalid();
    }

    return {
        page: Number(page),
        status
    };
}

module.exports = {
    TYPES,
    validateNotification,
    validateFilters
};
