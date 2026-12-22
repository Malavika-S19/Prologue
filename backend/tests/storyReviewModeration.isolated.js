"use strict";

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");

assert.equal(process.env.NODE_ENV, "test");
assert.equal(process.env.DB_NAME, "prologue_test_db");
assert.equal(process.env.DB_USER, "prologue_test_app");
assert.equal(process.env.DB_HOST, "localhost");

const pool = require("../config/db");

const model = require(
    "../models/storyReviewModerationModel"
);

let ready = false;

before(async () => {
    const [[db]] = await pool.query(
        "SELECT DATABASE() AS db, CURRENT_USER() AS account"
    );

    assert.equal(db.db, "prologue_test_db");
    assert.equal(db.account, "prologue_test_app@localhost");

    ready = true;
});

after(async () => {
    await pool.end();
});

test("Moderation model exports required functions", () => {
    assert.equal(typeof model.listReviews, "function");
    assert.equal(typeof model.moderateReview, "function");
});

test("Invalid review status rejected", async () => {
    assert.ok(ready);

    await assert.rejects(
        model.listReviews("1", { status: "deleted" }),
        { code: "INVALID_MODERATION_INPUT" }
    );
});

test("Invalid page rejected", async () => {
    await assert.rejects(
        model.listReviews("1", { page: "0" }),
        { code: "INVALID_MODERATION_INPUT" }
    );
});

test("Unknown query parameter rejected", async () => {
    await assert.rejects(
        model.listReviews("1", { extra: "value" }),
        { code: "INVALID_MODERATION_INPUT" }
    );
});

test("Invalid moderation action rejected", async () => {
    await assert.rejects(
        model.moderateReview("1", "1", {
            action: "delete",
            reason: "Test"
        }),
        { code: "INVALID_MODERATION_INPUT" }
    );
});

test("Empty moderation reason rejected", async () => {
    await assert.rejects(
        model.moderateReview("1", "1", {
            action: "hide",
            reason: "   "
        }),
        { code: "INVALID_MODERATION_INPUT" }
    );
});

test("Oversized moderation reason rejected", async () => {
    await assert.rejects(
        model.moderateReview("1", "1", {
            action: "hide",
            reason: "x".repeat(1001)
        }),
        { code: "INVALID_MODERATION_INPUT" }
    );
});

test("Unexpected request field rejected", async () => {
    await assert.rejects(
        model.moderateReview("1", "1", {
            action: "hide",
            reason: "Test",
            actorId: "2"
        }),
        { code: "INVALID_MODERATION_INPUT" }
    );
});

test("Invalid review ID rejected", async () => {
    await assert.rejects(
        model.moderateReview("1", "invalid", {
            action: "hide",
            reason: "Test"
        }),
        { code: "INVALID_LIBRARY_INPUT" }
    );
});

test("Nonexistent administrator denied", async () => {
    assert.ok(ready);

    const id = "18446744073709551615";

    const [rows] = await pool.execute(
        "SELECT id FROM users WHERE id = CAST(? AS UNSIGNED)",
        [id]
    );

    assert.equal(rows.length, 0);

    await assert.rejects(
        model.listReviews(id),
        { code: "PUBLICATION_MODERATION_FORBIDDEN" }
    );
});

test("Audit table is accessible", async () => {
    assert.ok(ready);

    const [[row]] = await pool.query(
        "SELECT COUNT(*) AS total FROM story_review_moderation_logs"
    );

    assert.ok(Number(row.total) >= 0);
});
