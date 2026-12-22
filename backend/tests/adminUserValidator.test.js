"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");

const {
    validateFilters,
    validateStatusAction
} = require("../validators/adminUserValidator");

test("Default administrator filters", () => {
    assert.deepEqual(validateFilters(), {
        page: 1,
        status: "all",
        role: "all",
        search: ""
    });
});

test("Valid administrator filters", () => {
    assert.deepEqual(
        validateFilters({
            page: "2",
            status: "active",
            role: "user",
            search: "  Reader  "
        }),
        {
            page: 2,
            status: "active",
            role: "user",
            search: "Reader"
        }
    );
});

const invalidFilters = [
    null,
    [],
    "invalid",
    { page: "0" },
    { page: "-1" },
    { page: "01" },
    { page: "1.5" },
    { page: "10000" },
    { page: 1 },
    { page: ["1", "2"] },
    { status: "deleted" },
    { status: ["active"] },
    { role: "superadmin" },
    { role: ["admin"] },
    { search: 123 },
    { search: "a".repeat(101) },
    { search: "hello\nworld" },
    { sort: "password_hash" },
    { password: "secret" }
];

invalidFilters.forEach((input, index) => {
    test("Reject invalid filter " + (index + 1), () => {
        assert.throws(
            () => validateFilters(input),
            { code: "INVALID_ADMIN_INPUT" }
        );
    });
});

for (const status of [
    "all",
    "active",
    "suspended",
    "deactivated"
]) {
    test("Accept status: " + status, () => {
        assert.equal(
            validateFilters({ status }).status,
            status
        );
    });
}

for (const role of [
    "all",
    "user",
    "moderator",
    "admin"
]) {
    test("Accept role: " + role, () => {
        assert.equal(
            validateFilters({ role }).role,
            role
        );
    });
}

test("Search treats wildcard characters as text", () => {
    assert.equal(
        validateFilters({ search: "%_" }).search,
        "%_"
    );
});

for (const action of ["suspend", "restore"]) {
    test("Valid action: " + action, () => {
        assert.deepEqual(
            validateStatusAction({
                action,
                reason: "  Account review  "
            }),
            {
                action,
                reason: "Account review"
            }
        );
    });
}

const invalidActions = [
    null,
    [],
    {},
    { action: "delete", reason: "Test" },
    { action: "promote", reason: "Test" },
    { action: "suspend" },
    { action: "suspend", reason: "" },
    { action: "suspend", reason: "   " },
    { action: "suspend", reason: 123 },
    { action: "suspend", reason: "a".repeat(501) },
    { action: "suspend", reason: "Test\nReason" },
    {
        action: "suspend",
        reason: "Test",
        role: "admin"
    },
    {
        action: "restore",
        reason: "Test",
        userId: "1"
    }
];

invalidActions.forEach((input, index) => {
    test("Reject invalid action " + (index + 1), () => {
        assert.throws(
            () => validateStatusAction(input),
            { code: "INVALID_ADMIN_INPUT" }
        );
    });
});

test("Maximum permitted reason length", () => {
    const reason = "a".repeat(500);

    assert.equal(
        validateStatusAction({
            action: "suspend",
            reason
        }).reason.length,
        500
    );
});
