"use strict";

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");

assert.equal(process.env.NODE_ENV, "test");
assert.equal(process.env.DB_NAME, "prologue_test_db");
assert.equal(process.env.DB_USER, "prologue_test_app");
assert.equal(process.env.DB_HOST, "localhost");

process.env.ENABLE_ACCOUNT_CLEANUP = "false";
process.env.ENABLE_PERMANENT_DELETION = "false";
process.env.ENABLE_MEDIA_CLEANUP = "false";
process.env.ENABLE_NEWSPAPER_SCHEDULER = "false";
process.env.ENABLE_MEMBERSHIP_REMINDERS = "false";
process.env.ENABLE_MEMBERSHIP_PAYMENTS = "false";

const pool = require("../config/db");
const app = require("../server");

const { createSession } = require("../models/sessionModel");
const { generateToken } = require("../utils/tokenUtils");
const { COOKIE_NAME } = require("../utils/cookieUtils");

const model = require("../models/storyReviewModerationModel");

const suffix = randomBytes(8).toString("hex");
const passwordHash = "unused-test-password-hash";

const users = [];

let admin;
let moderator;
let reader;
let storyId;
let reviewId;
let adminReviewId;
let server;
let baseUrl;
let safe = false;

async function createUser(role, label) {
    const username = "rm_" + label + "_" + suffix;
    const email = username + "@example.invalid";

    const [result] = await pool.execute(`
        INSERT INTO users (
            role_id,
            full_name,
            username,
            email,
            password_hash,
            email_verified_at,
            status
        )
        SELECT id, ?, ?, ?, ?, UTC_TIMESTAMP(), 'active'
        FROM roles
        WHERE name = ?
    `, [
        "Review Test " + label,
        username,
        email,
        passwordHash,
        role
    ]);

    assert.equal(result.affectedRows, 1);

    const user = {
        id: String(result.insertId),
        username,
        email
    };

    users.push(user);

    const sessionId = await createSession(
        user.id,
        passwordHash,
        "Review moderation test",
        email
    );

    assert.ok(sessionId);

    user.cookie =
        COOKIE_NAME + "=" +
        generateToken(user.id, sessionId);

    return user;
}

async function request(path, user, method = "GET", body) {
    const headers = {
        Origin: process.env.FRONTEND_URL,
        "Content-Type": "application/json"
    };

    if (user) {
        headers.Cookie = user.cookie;
    }

    const response = await fetch(baseUrl + path, {
        method,
        headers,
        body: body === undefined
            ? undefined
            : JSON.stringify(body),
        redirect: "manual",
        signal: AbortSignal.timeout(10000)
    });

    return {
        status: response.status,
        body: await response.json()
    };
}

async function action(user, action, reason = "Test moderation") {
    return request(
        "/reviews/" + reviewId + "/action",
        user,
        "POST",
        { action, reason }
    );
}

async function ratingSummary() {
    const [[row]] = await pool.execute(`
        SELECT COUNT(*) AS total,
               AVG(rating) AS average
        FROM story_reviews
        WHERE story_id = CAST(? AS UNSIGNED)
          AND status = 'active'
    `, [storyId]);

    return {
        total: Number(row.total),
        average: Number(row.average)
    };
}

before(async () => {
    const [[db]] = await pool.query(
        "SELECT DATABASE() AS db, CURRENT_USER() AS account"
    );

    assert.equal(db.db, "prologue_test_db");
    assert.equal(db.account, "prologue_test_app@localhost");

    safe = true;

    admin = await createUser("admin", "admin");
    moderator = await createUser("moderator", "mod");
    reader = await createUser("user", "reader");

    const [story] = await pool.execute(`
        INSERT INTO ai_stories (
            user_id, title, story_type, visibility
        )
        VALUES (?, ?, 'normal', 'private')
    `, [reader.id, "Moderation Test " + suffix]);

    storyId = String(story.insertId);

    const [review] = await pool.execute(`
        INSERT INTO story_reviews (
            user_id, story_id, rating, review_text
        )
        VALUES (?, ?, 1, 'Temporary test review')
    `, [reader.id, storyId]);

    reviewId = String(review.insertId);

    const [adminReview] = await pool.execute(`
        INSERT INTO story_reviews (
            user_id, story_id, rating, review_text
        )
        VALUES (?, ?, 5, 'Temporary admin review')
    `, [admin.id, storyId]);

    adminReviewId = String(adminReview.insertId);

    await new Promise((resolve, reject) => {
        server = app.listen(0, "127.0.0.1", resolve);
        server.once("error", reject);
    });

    baseUrl =
        "http://127.0.0.1:" +
        server.address().port +
        "/api/ai/moderation";
});

after(async () => {
    try {
        if (server) {
            await new Promise((resolve, reject) => {
                server.close(error => {
                    if (error) reject(error);
                    else resolve();
                });

                server.closeAllConnections();
            });
        }

        if (safe) {
            if (storyId) {
                await pool.execute(`
                    DELETE FROM story_reviews
                    WHERE story_id = CAST(? AS UNSIGNED)
                `, [storyId]);

                await pool.execute(`
                    DELETE FROM ai_stories
                    WHERE id = CAST(? AS UNSIGNED)
                      AND user_id = CAST(? AS UNSIGNED)
                `, [storyId, reader.id]);
            }

            for (const user of users) {
                await pool.execute(`
                    DELETE FROM user_sessions
                    WHERE user_id = CAST(? AS UNSIGNED)
                `, [user.id]);

                await pool.execute(`
                    DELETE FROM users
                    WHERE id = CAST(? AS UNSIGNED)
                      AND username = ?
                      AND email = ?
                `, [
                    user.id,
                    user.username,
                    user.email
                ]);
            }
        }
    } finally {
        await pool.end();
    }
});

test("Guest cannot list reviews", async () => {
    const result = await request("/reviews");
    assert.equal(result.status, 401);
});

test("Normal user cannot list reviews", async () => {
    const result = await request("/reviews", reader);
    assert.equal(result.status, 403);
});

test("Moderator cannot list admin reviews", async () => {
    const result = await request("/reviews", moderator);
    assert.equal(result.status, 403);
});

test("Administrator can list active reviews", async () => {
    const result = await request(
        "/reviews?status=active",
        admin
    );

    assert.equal(result.status, 200);
    assert.ok(Array.isArray(result.body.reviews));

    assert.ok(result.body.reviews.some(
        review => review.reviewId === reviewId
    ));
});

test("Normal user cannot hide reviews", async () => {
    const result = await action(reader, "hide");
    assert.equal(result.status, 403);
});

test("Moderator cannot hide reviews", async () => {
    const result = await action(moderator, "hide");
    assert.equal(result.status, 403);
});

test("Direct model access also denies ordinary users", async () => {
    await assert.rejects(
        model.moderateReview(reader.id, reviewId, {
            action: "hide",
            reason: "Unauthorized"
        }),
        { code: "PUBLICATION_MODERATION_FORBIDDEN" }
    );
});

test("Administrator cannot moderate own review", async () => {
    const result = await request(
        "/reviews/" + adminReviewId + "/action",
        admin,
        "POST",
        { action: "hide", reason: "Self moderation" }
    );

    assert.equal(result.status, 403);
});

test("Initial rating summary is correct", async () => {
    assert.deepEqual(await ratingSummary(), {
        total: 2,
        average: 3
    });
});

test("Administrator can hide review", async () => {
    const result = await action(admin, "hide");

    assert.equal(result.status, 200);
    assert.equal(result.body.status, "hidden");
});

test("Hidden review is excluded from active ratings", async () => {
    assert.deepEqual(await ratingSummary(), {
        total: 1,
        average: 5
    });
});

test("Hidden review appears in moderation listing", async () => {
    const result = await request(
        "/reviews?status=hidden",
        admin
    );

    assert.equal(result.status, 200);

    assert.ok(result.body.reviews.some(
        review => review.reviewId === reviewId
    ));
});

test("Duplicate hide action rejected", async () => {
    const result = await action(admin, "hide");
    assert.equal(result.status, 409);
});

test("Administrator can restore review", async () => {
    const result = await action(admin, "restore");

    assert.equal(result.status, 200);
    assert.equal(result.body.status, "active");
});

test("Restored review contributes to ratings again", async () => {
    assert.deepEqual(await ratingSummary(), {
        total: 2,
        average: 3
    });
});

test("Duplicate restore action rejected", async () => {
    const result = await action(admin, "restore");
    assert.equal(result.status, 409);
});

test("Empty moderation reason rejected through API", async () => {
    const result = await action(admin, "hide", " ");
    assert.equal(result.status, 400);
});

test("Missing review returns 404", async () => {
    const id = "18446744073709551615";

    const [rows] = await pool.execute(`
        SELECT id FROM story_reviews
        WHERE id = CAST(? AS UNSIGNED)
    `, [id]);

    assert.equal(rows.length, 0);

    const result = await request(
        "/reviews/" + id + "/action",
        admin,
        "POST",
        { action: "hide", reason: "Missing review" }
    );

    assert.equal(result.status, 404);
});

test("Exactly two successful moderation actions audited", async () => {
    const [rows] = await pool.execute(`
        SELECT CAST(actor_id AS CHAR) AS actorId,
               action,
               reason
        FROM story_review_moderation_logs
        WHERE review_id = CAST(? AS UNSIGNED)
        ORDER BY id
    `, [reviewId]);

    assert.equal(rows.length, 2);

    assert.deepEqual(
        rows.map(row => row.action),
        ["hide", "restore"]
    );

    for (const row of rows) {
        assert.equal(row.actorId, admin.id);
        assert.equal(row.reason, "Test moderation");
    }
});

