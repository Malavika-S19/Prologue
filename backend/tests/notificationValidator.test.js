const { test } = require("node:test");
const assert = require("node:assert/strict");

const {
    TYPES,
    validateNotification,
    validateFilters
} = require("../validators/notificationValidator");

const valid = {
    userId: "1",
    type: "membership_renewal",
    title: "Membership reminder",
    message: "Your membership expires soon.",
    referenceId: "2",
    deduplicationKey: "membership_renewal:2:20270101"
};

test("Valid notification accepted", () => {
    assert.deepEqual(validateNotification(valid), valid);
});

test("Notification text is trimmed", () => {
    const result = validateNotification({
        ...valid,
        title: "  Reminder  "
    });

    assert.equal(result.title, "Reminder");
});

test("Optional reference ID", () => {
    assert.equal(
        validateNotification({
            ...valid,
            referenceId: null
        }).referenceId,
        null
    );
});

for (const type of TYPES) {
    test("Supported notification type: " + type, () => {
        assert.equal(
            validateNotification({ ...valid, type }).type,
            type
        );
    });
}

const invalidCases = [
    ["Missing input", null],
    ["Array input", []],
    ["Unknown field", { ...valid, isAdmin: true }],
    ["Invalid user ID", { ...valid, userId: "0" }],
    ["Numeric user ID", { ...valid, userId: 1 }],
    ["Invalid reference", { ...valid, referenceId: "-1" }],
    ["Unknown type", { ...valid, type: "custom" }],
    ["Empty title", { ...valid, title: " " }],
    ["Long title", { ...valid, title: "a".repeat(151) }],
    ["Empty message", { ...valid, message: "" }],
    ["Long message", { ...valid, message: "a".repeat(1001) }],
    ["Control character", { ...valid, title: "a\nb" }],
    ["Empty key", { ...valid, deduplicationKey: "" }],
    ["Invalid key", { ...valid, deduplicationKey: "a b" }],
    ["Long key", { ...valid, deduplicationKey: "a".repeat(192) }]
];

for (const [name, input] of invalidCases) {
    test("Rejects " + name, () => {
        assert.throws(() => validateNotification(input));
    });
}

test("Default notification filters", () => {
    assert.deepEqual(validateFilters(), {
        page: 1,
        status: "all"
    });
});

for (const status of ["all", "read", "unread"]) {
    test("Accepts filter " + status, () => {
        assert.deepEqual(
            validateFilters({ page: "2", status }),
            { page: 2, status }
        );
    });
}

for (const page of [
    "0", "-1", "1.5", "01", "10000", 1, [], null
]) {
    test("Rejects invalid page " + JSON.stringify(page), () => {
        assert.throws(() => validateFilters({ page }));
    });
}

test("Rejects unknown filter status", () => {
    assert.throws(() =>
        validateFilters({ status: "deleted" })
    );
});

test("Rejects user ID injection in filters", () => {
    assert.throws(() =>
        validateFilters({ userId: "2" })
    );
});
