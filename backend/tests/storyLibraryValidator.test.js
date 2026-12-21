"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
    validateCollection,
    validateId,
    validatePage
} = require("../validators/storyLibraryValidator");

test("Library validator: accepts valid collection", () => {
    assert.deepEqual(
        validateCollection({
            name: "Fantasy",
            description: "My favourite stories"
        }),
        {
            name: "Fantasy",
            description: "My favourite stories"
        }
    );
});

test("Library validator: trims collection text", () => {
    assert.deepEqual(
        validateCollection({
            name: "  Mystery  ",
            description: "  Stories  "
        }),
        {
            name: "Mystery",
            description: "Stories"
        }
    );
});

test("Library validator: accepts missing description", () => {
    assert.deepEqual(
        validateCollection({ name: "Fantasy" }),
        { name: "Fantasy", description: null }
    );
});

test("Library validator: rejects empty name", () => {
    assert.equal(
        validateCollection({ name: "   " }),
        null
    );
});

test("Library validator: rejects oversized name", () => {
    assert.equal(
        validateCollection({ name: "a".repeat(101) }),
        null
    );
});

test("Library validator: rejects oversized description", () => {
    assert.equal(
        validateCollection({
            name: "Fantasy",
            description: "a".repeat(501)
        }),
        null
    );
});

test("Library validator: rejects injected user ID", () => {
    assert.equal(
        validateCollection({
            name: "Fantasy",
            userId: "1"
        }),
        null
    );
});

test("Library validator: rejects invalid body types", () => {
    for (const value of [null, [], 123, "Fantasy", {}]) {
        assert.equal(validateCollection(value), null);
    }
});

test("Library validator: rejects control characters", () => {
    assert.equal(
        validateCollection({ name: "Test\u0000Name" }),
        null
    );
});

test("Library validator: rejects invalid description type", () => {
    assert.equal(
        validateCollection({
            name: "Fantasy",
            description: 123
        }),
        null
    );
});

test("Library validator: validates identifiers", () => {
    assert.equal(validateId("1"), true);
    assert.equal(validateId("0"), false);
    assert.equal(validateId(1), false);
    assert.equal(
        validateId("18446744073709551616"),
        false
    );
});

test("Library validator: validates pagination", () => {
    assert.equal(validatePage(undefined), 1);
    assert.equal(validatePage("2"), 2);
    assert.equal(validatePage("0"), null);
    assert.equal(validatePage("10000"), null);
});

