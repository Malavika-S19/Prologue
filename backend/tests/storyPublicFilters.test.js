"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
    validatePublicFilters
} = require("../models/storyPublicQueryModel");

test("Public story filters: defaults", () => {
    assert.deepEqual(validatePublicFilters({}), {
        page: 1,
        genre: null,
        mood: null,
        storyType: null,
        language: null,
        length: null
    });
});

test("Public story filters: valid combination", () => {
    assert.deepEqual(validatePublicFilters({
        page: "2",
        storyType: "interactive",
        language: "ml",
        length: "short"
    }), {
        page: 2,
        genre: null,
        mood: null,
        storyType: "interactive",
        language: "ml",
        length: "short"
    });
});

test("Public story filters: invalid page", () => {
    assert.equal(
        validatePublicFilters({ page: "0" }),
        null
    );
});

test("Public story filters: invalid story type", () => {
    assert.equal(
        validatePublicFilters({ storyType: "unknown" }),
        null
    );
});

test("Public story filters: invalid language", () => {
    assert.equal(
        validatePublicFilters({ language: "invalid language" }),
        null
    );
});

test("Public story filters: invalid length", () => {
    assert.equal(
        validatePublicFilters({ length: "huge" }),
        null
    );
});

test("Public story filters: rejects injected visibility", () => {
    assert.equal(
        validatePublicFilters({ visibility: "private" }),
        null
    );
});

test("Public story filters: rejects injected status", () => {
    assert.equal(
        validatePublicFilters({ status: "pending_review" }),
        null
    );
});

test("Public story filters: rejects injected identity", () => {
    assert.equal(
        validatePublicFilters({ userId: "1" }),
        null
    );
});

test("Public story filters: rejects array input", () => {
    assert.equal(
        validatePublicFilters({
            storyType: ["normal", "interactive"]
        }),
        null
    );
});

test("Public story filters: valid genre", () => {
    const result = validatePublicFilters({
        genre: "fantasy"
    });
    assert.equal(result.genre, "fantasy");
    assert.equal(result.mood, null);
});

test("Public story filters: valid mood", () => {
    const result = validatePublicFilters({
        mood: "happy"
    });
    assert.equal(result.mood, "happy");
    assert.equal(result.genre, null);
});

test("Public story filters: combined metadata", () => {
    assert.deepEqual(validatePublicFilters({
        genre: "mystery",
        mood: "mysterious",
        length: "short"
    }), {
        page: 1,
        genre: "mystery",
        mood: "mysterious",
        storyType: null,
        language: null,
        length: "short"
    });
});

test("Public story filters: invalid genre", () => {
    assert.equal(
        validatePublicFilters({ genre: "unknown" }),
        null
    );
});

test("Public story filters: invalid mood", () => {
    assert.equal(
        validatePublicFilters({ mood: "unknown" }),
        null
    );
});

test("Public story filters: rejects metadata arrays", () => {
    assert.equal(
        validatePublicFilters({ genre: ["fantasy"] }),
        null
    );

    assert.equal(
        validatePublicFilters({ mood: ["happy"] }),
        null
    );
});
