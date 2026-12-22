const test = require("node:test");
const assert = require("node:assert/strict");

const {
    validatePage,
    validateFilters,
    validateStatusAction
} = require(
    "../validators/membershipManagementValidator"
);

test("Default page is one", () => {
    assert.equal(validatePage(), 1);
});

test("Valid page is accepted", () => {
    assert.equal(validatePage("5"), 5);
});

for (const value of [
    "0", "-1", "1.5", "10000",
    "", null, 1, "abc"
]) {
    test("Reject invalid page " + value, () => {
        assert.throws(
            () => validatePage(value),
            { code: "INVALID_MEMBERSHIP_INPUT" }
        );
    });
}

test("Default filters", () => {
    assert.deepEqual(validateFilters({}), {
        page: 1,
        status: null
    });
});

for (const status of [
    "pending", "active", "expired", "suspended"
]) {
    test("Accept status " + status, () => {
        assert.equal(
            validateFilters({ status }).status,
            status
        );
    });
}

for (const input of [
    null,
    [],
    { status: "verified" },
    { status: ["active"] },
    { userId: "1" },
    { role: "admin" }
]) {
    test("Reject invalid filter " + JSON.stringify(input), () => {
        assert.throws(
            () => validateFilters(input),
            { code: "INVALID_MEMBERSHIP_INPUT" }
        );
    });
}

for (const action of ["suspend", "restore"]) {
    test("Accept action " + action, () => {
        assert.equal(
            validateStatusAction({ action }),
            action
        );
    });
}

for (const input of [
    null,
    [],
    {},
    { action: "activate" },
    { action: "renew" },
    { action: "active" },
    { action: "restore", expiresAt: "2099-01-01" },
    { action: "suspend", adminId: "1" }
]) {
    test("Reject invalid action " + JSON.stringify(input), () => {
        assert.throws(
            () => validateStatusAction(input),
            { code: "INVALID_MEMBERSHIP_INPUT" }
        );
    });
}
