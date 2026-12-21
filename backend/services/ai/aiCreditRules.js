"use strict";

const DAILY_CREDIT_LIMIT = 10;

const OPERATION_COSTS = Object.freeze({
    normal_short: 1,
    normal_medium: 2,
    normal_long: 3,
    interactive_start: 1,
    continue_chapter: 1,
    generate_branch: 1,
    generate_ending: 1
});

class AICreditError extends Error {
    constructor(code) {
        super(code);
        this.name = "AICreditError";
        this.code = code;
    }
}

function getCreditCost(operation) {
    if (
        typeof operation !== "string" ||
        !Object.hasOwn(OPERATION_COSTS, operation)
    ) {
        throw new AICreditError("INVALID_AI_OPERATION");
    }

    return OPERATION_COSTS[operation];
}

function getUsageDate(now = new Date()) {
    if (
        !(now instanceof Date) ||
        !Number.isFinite(now.getTime())
    ) {
        throw new AICreditError("INVALID_USAGE_DATE");
    }

    const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    }).formatToParts(now);

    const values = Object.fromEntries(
        parts.map(part => [part.type, part.value])
    );

    return `${values.year}-${values.month}-${values.day}`;
}

function getAvailableCredits(usage) {
    if (!usage || typeof usage !== "object") {
        throw new AICreditError("INVALID_CREDIT_BALANCE");
    }

    const {
        credit_limit: limit,
        used_credits: used,
        reserved_credits: reserved
    } = usage;

    if (
        ![limit, used, reserved].every(
            value => Number.isSafeInteger(value) &&
                value >= 0 &&
                value <= 65535
        ) ||
        limit === 0 ||
        used + reserved > limit
    ) {
        throw new AICreditError("INVALID_CREDIT_BALANCE");
    }

    return limit - used - reserved;
}

function assertCanReserve(usage, operation, hasActiveRequest) {
    const cost = getCreditCost(operation);
    const available = getAvailableCredits(usage);

    if (typeof hasActiveRequest !== "boolean") {
        throw new AICreditError("INVALID_REQUEST_STATE");
    }

    if (hasActiveRequest) {
        throw new AICreditError("AI_GENERATION_IN_PROGRESS");
    }

    if (available < cost) {
        throw new AICreditError("INSUFFICIENT_AI_CREDITS");
    }

    return {
        creditCost: cost,
        availableBefore: available,
        availableAfter: available - cost
    };
}

function validateRequestIdentity(idempotencyKey, requestHash) {
    if (
        typeof idempotencyKey !== "string" ||
        !/^[A-Za-z0-9_-]{1,100}$/.test(idempotencyKey)
    ) {
        throw new AICreditError("INVALID_IDEMPOTENCY_KEY");
    }

    if (
        typeof requestHash !== "string" ||
        !/^[a-f0-9]{64}$/.test(requestHash)
    ) {
        throw new AICreditError("INVALID_REQUEST_HASH");
    }

    return {
        idempotencyKey,
        requestHash
    };
}

module.exports = {
    DAILY_CREDIT_LIMIT,
    OPERATION_COSTS,
    AICreditError,
    getCreditCost,
    getUsageDate,
    getAvailableCredits,
    assertCanReserve,
    validateRequestIdentity
};
