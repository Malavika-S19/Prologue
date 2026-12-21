"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
    DAILY_CREDIT_LIMIT,
    getCreditCost,
    getUsageDate,
    getAvailableCredits,
    assertCanReserve,
    validateRequestIdentity
} = require("../services/ai/aiCreditRules");

function balance(used = 0, reserved = 0, limit = 10) {
    return {
        credit_limit: limit,
        used_credits: used,
        reserved_credits: reserved
    };
}

test("daily allowance is 10 credits", () => {
    assert.equal(DAILY_CREDIT_LIMIT, 10);
});

const costs = {
    normal_short: 1,
    normal_medium: 2,
    normal_long: 3,
    interactive_start: 1,
    continue_chapter: 1,
    generate_branch: 1,
    generate_ending: 1
};

for (const [operation, cost] of Object.entries(costs)) {
    test(`${operation} costs ${cost} credits`, () => {
        assert.equal(getCreditCost(operation), cost);
    });
}

for (const operation of [
    "unknown", "constructor", "__proto__", null, 1
]) {
    test(`rejects invalid operation: ${operation}`, () => {
        assert.throws(
            () => getCreditCost(operation),
            { code: "INVALID_AI_OPERATION" }
        );
    });
}

test("IST date immediately before midnight", () => {
    assert.equal(
        getUsageDate(new Date("2026-12-21T18:29:59.999Z")),
        "2026-12-21"
    );
});

test("IST date resets exactly at midnight", () => {
    assert.equal(
        getUsageDate(new Date("2026-12-21T18:30:00.000Z")),
        "2026-12-22"
    );
});

test("IST date handles year rollover", () => {
    assert.equal(
        getUsageDate(new Date("2026-12-31T18:30:00Z")),
        "2027-01-01"
    );
});

test("invalid date is rejected", () => {
    assert.throws(
        () => getUsageDate(new Date("invalid")),
        { code: "INVALID_USAGE_DATE" }
    );
});

test("new user has 10 available credits", () => {
    assert.equal(getAvailableCredits(balance()), 10);
});

test("used and reserved credits reduce availability", () => {
    assert.equal(getAvailableCredits(balance(3, 2)), 5);
});

test("exhausted balance returns zero", () => {
    assert.equal(getAvailableCredits(balance(8, 2)), 0);
});

const invalidBalances = [
    null,
    balance(-1),
    balance(11),
    balance(8, 3),
    balance(0, 0, 0),
    balance(1.5),
    balance("2"),
    balance(0, -1),
    balance(0, 0, 65536)
];

invalidBalances.forEach((usage, index) => {
    test(`rejects invalid balance ${index + 1}`, () => {
        assert.throws(
            () => getAvailableCredits(usage),
            { code: "INVALID_CREDIT_BALANCE" }
        );
    });
});

test("long story can reserve three credits", () => {
    assert.deepEqual(
        assertCanReserve(balance(), "normal_long", false),
        {
            creditCost: 3,
            availableBefore: 10,
            availableAfter: 7
        }
    );
});

test("exact remaining balance can be reserved", () => {
    assert.equal(
        assertCanReserve(balance(8), "normal_medium", false)
            .availableAfter,
        0
    );
});

test("insufficient credits prevent generation", () => {
    assert.throws(
        () => assertCanReserve(
            balance(8), "normal_long", false
        ),
        { code: "INSUFFICIENT_AI_CREDITS" }
    );
});

test("active generation prevents another request", () => {
    assert.throws(
        () => assertCanReserve(
            balance(0, 1), "normal_short", true
        ),
        { code: "AI_GENERATION_IN_PROGRESS" }
    );
});

test("active generation is blocked even after midnight", () => {
    assert.throws(
        () => assertCanReserve(
            balance(), "normal_short", true
        ),
        { code: "AI_GENERATION_IN_PROGRESS" }
    );
});

test("missing active request state fails closed", () => {
    assert.throws(
        () => assertCanReserve(balance(), "normal_short"),
        { code: "INVALID_REQUEST_STATE" }
    );
});

test("valid request identity is accepted", () => {
    const hash = "a".repeat(64);

    assert.deepEqual(
        validateRequestIdentity("request-123", hash),
        {
            idempotencyKey: "request-123",
            requestHash: hash
        }
    );
});

for (const key of ["", " ", "a".repeat(101), "abc\nxyz", null]) {
    test(`rejects invalid key ${JSON.stringify(key)}`, () => {
        assert.throws(
            () => validateRequestIdentity(key, "a".repeat(64)),
            { code: "INVALID_IDEMPOTENCY_KEY" }
        );
    });
}

for (const hash of ["", "a".repeat(63), "g".repeat(64), null]) {
    test(`rejects invalid hash ${JSON.stringify(hash)}`, () => {
        assert.throws(
            () => validateRequestIdentity("request-123", hash),
            { code: "INVALID_REQUEST_HASH" }
        );
    });
}
