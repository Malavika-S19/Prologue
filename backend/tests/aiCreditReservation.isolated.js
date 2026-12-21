"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

if (
    process.env.NODE_ENV !== "test" ||
    process.env.DB_NAME !== "prologue_test_db" ||
    process.env.DB_USER !== "prologue_test_app" ||
    process.env.DB_HOST !== "localhost" ||
    !process.env.DB_PASSWORD
) {
    throw new Error("Unsafe test environment.");
}

process.env.ENABLE_AI_GENERATION = "false";
process.env.ENABLE_ACCOUNT_CLEANUP = "false";
process.env.ENABLE_PERMANENT_DELETION = "false";
process.env.ENABLE_MEDIA_CLEANUP = "false";
process.env.EMAIL_MODE = "test";

const pool = require("../config/db");

const {
    reserveCredits,
    validateUserId
} = require("../models/aiCreditTransactionModel");

const fixtures = [];
let safeConnection = false;

test.before(async () => {
    const [rows] = await pool.query(`
        SELECT DATABASE() AS db,
               CURRENT_USER() AS account
    `);

    assert.equal(rows[0].db, "prologue_test_db");
    assert.equal(
        rows[0].account,
        "prologue_test_app@localhost"
    );

    safeConnection = true;
});

async function createUser({
    status = "active",
    verified = true
} = {}) {
    assert.equal(safeConnection, true);

    const username =
        "aicredit_" + crypto.randomBytes(8).toString("hex");

    const email = username + "@example.invalid";

    await pool.execute(`
        INSERT INTO users (
            role_id,
            full_name,
            username,
            email,
            password_hash,
            email_verified_at,
            status
        )
        VALUES (
            (SELECT id FROM roles WHERE name = 'user'),
            ?, ?, ?, ?,
            IF(?, UTC_TIMESTAMP(), NULL),
            ?
        )
    `, [
        "Temporary AI Credit Test",
        username,
        email,
        "unused-test-password-hash",
        verified ? 1 : 0,
        status
    ]);

    const [rows] = await pool.execute(`
        SELECT CAST(id AS CHAR) AS id
        FROM users
        WHERE username = ? AND email = ?
    `, [username, email]);

    assert.equal(rows.length, 1);

    const fixture = {
        userId: rows[0].id,
        username,
        email
    };

    fixtures.push(fixture);

    return fixture.userId;
}

function request(userId, operation = "normal_short") {
    return {
        userId,
        operation,
        idempotencyKey: crypto.randomUUID(),
        requestHash: crypto.randomBytes(32).toString("hex")
    };
}

async function getUsage(userId) {
    const [rows] = await pool.execute(`
        SELECT credit_limit, used_credits, reserved_credits
        FROM ai_daily_usage
        WHERE user_id = ?
    `, [userId]);

    return rows;
}

async function getRequestCount(userId) {
    const [rows] = await pool.execute(`
        SELECT COUNT(*) AS total
        FROM ai_generation_requests
        WHERE user_id = ?
    `, [userId]);

    return Number(rows[0].total);
}

test("rejects invalid user IDs", () => {
    for (const id of [
        null, 1, "0", "-1", "abc",
        "18446744073709551616"
    ]) {
        assert.throws(
            () => validateUserId(id),
            { code: "INVALID_USER_ID" }
        );
    }
});

test("preserves large valid user IDs", () => {
    assert.equal(
        validateUserId("18446744073709551615"),
        "18446744073709551615"
    );
});

test("reserves three credits for a long story", async () => {
    const userId = await createUser();

    const result = await reserveCredits(
        request(userId, "normal_long")
    );

    assert.equal(result.created, true);
    assert.equal(result.creditCost, 3);
    assert.equal(result.availableCredits, 7);
    assert.equal(result.status, "reserved");

    const rows = await getUsage(userId);

    assert.equal(rows.length, 1);
    assert.equal(rows[0].credit_limit, 10);
    assert.equal(rows[0].used_credits, 0);
    assert.equal(rows[0].reserved_credits, 3);

    assert.equal(await getRequestCount(userId), 1);
});

test("replaying the same request reserves only once", async () => {
    const userId = await createUser();
    const input = request(userId, "normal_medium");

    const first = await reserveCredits(input);
    const second = await reserveCredits(input);

    assert.equal(second.created, false);
    assert.equal(second.requestId, first.requestId);

    const rows = await getUsage(userId);

    assert.equal(rows[0].reserved_credits, 2);
    assert.equal(await getRequestCount(userId), 1);
});

test("same key with different hash is rejected", async () => {
    const userId = await createUser();
    const input = request(userId);

    await reserveCredits(input);

    await assert.rejects(
        reserveCredits({
            ...input,
            requestHash: crypto.randomBytes(32).toString("hex")
        }),
        { code: "AI_IDEMPOTENCY_CONFLICT" }
    );

    assert.equal(await getRequestCount(userId), 1);
});

test("same key with different operation is rejected", async () => {
    const userId = await createUser();
    const input = request(userId);

    await reserveCredits(input);

    await assert.rejects(
        reserveCredits({
            ...input,
            operation: "normal_long"
        }),
        { code: "AI_IDEMPOTENCY_CONFLICT" }
    );
});

test("second active generation is rejected", async () => {
    const userId = await createUser();

    await reserveCredits(request(userId));

    await assert.rejects(
        reserveCredits(request(userId)),
        { code: "AI_GENERATION_IN_PROGRESS" }
    );

    const rows = await getUsage(userId);

    assert.equal(rows[0].reserved_credits, 1);
    assert.equal(await getRequestCount(userId), 1);
});

test("simultaneous requests cannot both reserve", async () => {
    const userId = await createUser();

    const results = await Promise.allSettled([
        reserveCredits(request(userId, "normal_long")),
        reserveCredits(request(userId, "normal_medium"))
    ]);

    const successes = results.filter(
        result => result.status === "fulfilled"
    );

    const failures = results.filter(
        result => result.status === "rejected"
    );

    assert.equal(successes.length, 1);
    assert.equal(failures.length, 1);

    assert.equal(
        failures[0].reason.code,
        "AI_GENERATION_IN_PROGRESS"
    );

    const rows = await getUsage(userId);

    assert.equal(
        rows[0].reserved_credits,
        successes[0].value.creditCost
    );

    assert.equal(await getRequestCount(userId), 1);
});

test("simultaneous duplicate requests reserve once", async () => {
    const userId = await createUser();
    const input = request(userId);

    const results = await Promise.all([
        reserveCredits(input),
        reserveCredits(input)
    ]);

    assert.equal(
        results.filter(result => result.created).length,
        1
    );

    assert.equal(
        results[0].requestId,
        results[1].requestId
    );

    const rows = await getUsage(userId);

    assert.equal(rows[0].reserved_credits, 1);
    assert.equal(await getRequestCount(userId), 1);
});

test("different users can reserve independently", async () => {
    const firstUser = await createUser();
    const secondUser = await createUser();

    const results = await Promise.all([
        reserveCredits(request(firstUser)),
        reserveCredits(request(secondUser))
    ]);

    assert.equal(results[0].created, true);
    assert.equal(results[1].created, true);
});

test("unverified users cannot reserve credits", async () => {
    const userId = await createUser({
        verified: false
    });

    await assert.rejects(
        reserveCredits(request(userId)),
        { code: "AI_USER_INELIGIBLE" }
    );

    assert.equal((await getUsage(userId)).length, 0);
    assert.equal(await getRequestCount(userId), 0);
});

test("suspended users cannot reserve credits", async () => {
    const userId = await createUser({
        status: "suspended"
    });

    await assert.rejects(
        reserveCredits(request(userId)),
        { code: "AI_USER_INELIGIBLE" }
    );

    assert.equal((await getUsage(userId)).length, 0);
});

test("deactivated users cannot reserve credits", async () => {
    const userId = await createUser({
        status: "deactivated"
    });

    await assert.rejects(
        reserveCredits(request(userId)),
        { code: "AI_USER_INELIGIBLE" }
    );

    assert.equal((await getUsage(userId)).length, 0);
});

test("insufficient credits do not create a request", async () => {
    const userId = await createUser();

    await pool.execute(`
        INSERT INTO ai_daily_usage (
            user_id, usage_date,
            credit_limit, used_credits, reserved_credits
        )
        VALUES (
            ?,
            DATE(UTC_TIMESTAMP() + INTERVAL 330 MINUTE),
            10, 9, 0
        )
    `, [userId]);

    await assert.rejects(
        reserveCredits(request(userId, "normal_long")),
        { code: "INSUFFICIENT_AI_CREDITS" }
    );

    const rows = await getUsage(userId);

    assert.equal(rows[0].used_credits, 9);
    assert.equal(rows[0].reserved_credits, 0);
    assert.equal(await getRequestCount(userId), 0);
});

test("active request from yesterday blocks generation", async () => {
    const userId = await createUser();

    await pool.execute(`
        INSERT INTO ai_daily_usage (
            user_id, usage_date,
            credit_limit, used_credits, reserved_credits
        )
        VALUES (
            ?,
            DATE(UTC_TIMESTAMP() + INTERVAL 330 MINUTE)
                - INTERVAL 1 DAY,
            10, 0, 1
        )
    `, [userId]);

    const input = request(userId);

    await pool.execute(`
        INSERT INTO ai_generation_requests (
            user_id,
            daily_usage_id,
            usage_date,
            idempotency_key,
            request_hash,
            operation,
            credit_cost,
            status,
            credit_status,
            reserved_at,
            reservation_expires_at
        )
        SELECT
            user_id,
            id,
            usage_date,
            ?, ?,
            'normal_short',
            1,
            'processing',
            'reserved',
            UTC_TIMESTAMP() - INTERVAL 1 MINUTE,
            UTC_TIMESTAMP() + INTERVAL 4 MINUTE
        FROM ai_daily_usage
        WHERE user_id = ?
    `, [
        input.idempotencyKey,
        input.requestHash,
        userId
    ]);

    await assert.rejects(
        reserveCredits(request(userId)),
        { code: "AI_GENERATION_IN_PROGRESS" }
    );

    assert.equal((await getUsage(userId)).length, 1);
    assert.equal(await getRequestCount(userId), 1);
});

test.after(async () => {
    try {
        if (safeConnection) {
            for (const fixture of fixtures) {
                const connection = await pool.getConnection();

                try {
                    await connection.beginTransaction();

                    const [users] = await connection.execute(`
                        SELECT id
                        FROM users
                        WHERE id = ?
                          AND username = ?
                          AND email = ?
                        FOR UPDATE
                    `, [
                        fixture.userId,
                        fixture.username,
                        fixture.email
                    ]);

                    if (users.length === 1) {
                        await connection.execute(`
                            DELETE FROM ai_generation_requests
                            WHERE user_id = ?
                        `, [fixture.userId]);

                        await connection.execute(`
                            DELETE FROM ai_daily_usage
                            WHERE user_id = ?
                        `, [fixture.userId]);

                        await connection.execute(`
                            DELETE FROM users
                            WHERE id = ?
                              AND username = ?
                              AND email = ?
                        `, [
                            fixture.userId,
                            fixture.username,
                            fixture.email
                        ]);
                    }

                    await connection.commit();

                } catch (error) {
                    await connection.rollback();
                    throw error;

                } finally {
                    connection.release();
                }
            }
        }
    } finally {
        await pool.end();
    }
});
