"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
    validateId,
    validatePosition,
    validatePage,
    validBody
} = require("../validators/storyReadingValidator");

test("Accepts valid reading IDs", () => {
    assert.equal(validateId("1"), true);
    assert.equal(
        validateId("18446744073709551615"),
        true
    );
});

test("Rejects invalid reading IDs", () => {
    for (const value of [
        1, null, "", "0", "-1", "01",
        "abc", "18446744073709551616"
    ]) {
        assert.equal(validateId(value), false);
    }
});

test("Accepts valid reading positions", () => {
    for (const value of [0, 10, 25.25, 99.99, 100]) {
        assert.equal(validatePosition(value), true);
    }
});

test("Rejects invalid reading positions", () => {
    for (const value of [
        -1, 101, NaN, Infinity,
        "50", null, 10.123
    ]) {
        assert.equal(validatePosition(value), false);
    }
});

test("Accepts valid pagination", () => {
    assert.equal(validatePage(undefined), 1);
    assert.equal(validatePage("2"), 2);
    assert.equal(validatePage("9999"), 9999);
});

test("Rejects invalid pagination", () => {
    for (const value of [
        "0", "-1", "abc", "10000", "1.5", []
    ]) {
        assert.equal(validatePage(value), null);
    }
});

test("Accepts allowed request fields", () => {
    assert.equal(
        validBody(
            { storyId: "1", chapterId: "2" },
            ["storyId", "chapterId"]
        ),
        true
    );
});

test("Rejects injected user identity", () => {
    assert.equal(
        validBody(
            { storyId: "1", userId: "2" },
            ["storyId"]
        ),
        false
    );
});

test("Rejects invalid request bodies", () => {
    for (const value of [null, [], "text", 123]) {
        assert.equal(validBody(value, []), false);
    }
});
