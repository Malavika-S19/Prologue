"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
    validateRating,
    validateReview,
    validateReviewFilters
} = require("../validators/storyReviewValidator");

test("Review validator: accepts ratings from 1 to 5", () => {
    for (const rating of [1, 2, 3, 4, 5]) {
        assert.equal(validateRating(rating), true);
    }
});

test("Review validator: rejects invalid ratings", () => {
    for (const rating of [0, 6, -1, 2.5, "5", null, NaN]) {
        assert.equal(validateRating(rating), false);
    }
});

test("Review validator: accepts rating without text", () => {
    assert.deepEqual(validateReview({ rating: 5 }), {
        rating: 5,
        reviewText: null,
        containsSpoilers: false
    });
});

test("Review validator: accepts written review", () => {
    assert.deepEqual(validateReview({
        rating: 4,
        reviewText: "  Great story  ",
        containsSpoilers: false
    }), {
        rating: 4,
        reviewText: "Great story",
        containsSpoilers: false
    });
});

test("Review validator: accepts spoiler review", () => {
    assert.equal(validateReview({
        rating: 5,
        reviewText: "Unexpected ending",
        containsSpoilers: true
    }).containsSpoilers, true);
});

test("Review validator: rejects spoiler without text", () => {
    assert.equal(validateReview({
        rating: 5,
        containsSpoilers: true
    }), null);
});

test("Review validator: rejects oversized review", () => {
    assert.equal(validateReview({
        rating: 5,
        reviewText: "a".repeat(3001)
    }), null);
});

test("Review validator: accepts maximum review length", () => {
    assert.equal(validateReview({
        rating: 5,
        reviewText: "a".repeat(3000)
    }).reviewText.length, 3000);
});

test("Review validator: rejects invalid text type", () => {
    assert.equal(validateReview({
        rating: 5,
        reviewText: 123
    }), null);
});

test("Review validator: rejects invalid spoiler type", () => {
    assert.equal(validateReview({
        rating: 5,
        containsSpoilers: "true"
    }), null);
});

test("Review validator: rejects injected user ID", () => {
    assert.equal(validateReview({
        rating: 5,
        userId: "1"
    }), null);
});

test("Review validator: rejects control characters", () => {
    assert.equal(validateReview({
        rating: 5,
        reviewText: "Test\u0000review"
    }), null);
});

test("Review validator: default filters", () => {
    assert.deepEqual(validateReviewFilters({}), {
        page: 1,
        sort: "newest",
        rating: null,
        spoilers: "hide"
    });
});

test("Review validator: accepts valid filters", () => {
    assert.deepEqual(validateReviewFilters({
        page: "2",
        sort: "highest",
        rating: "5",
        spoilers: "include"
    }), {
        page: 2,
        sort: "highest",
        rating: 5,
        spoilers: "include"
    });
});

test("Review validator: rejects invalid filters", () => {
    for (const query of [
        { page: "0" },
        { sort: "invalid" },
        { rating: "6" },
        { spoilers: "invalid" },
        { userId: "1" },
        { sort: ["newest", "oldest"] }
    ]) {
        assert.equal(validateReviewFilters(query), null);
    }
});

