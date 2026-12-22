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


const {
    startProcessing,
    releaseCredits,
    completeGeneration
} = require("../models/aiCreditSettlementModel");

function sampleStory(interactive = false) {
    return {
        title: "The Hidden Library",
        description: "A temporary test story.",
        chapterTitle: "The Secret Door",
        content: "A reader discovers a hidden library.",
        contextSummary: "The reader finds a secret door.",
        language: "en",
        length: "medium",
        choices: interactive
            ? ["Open the door", "Call a friend", "Leave"]
            : []
    };
}

async function prepare(operation = "normal_long") {
    const userId = await createUser();
    const reservation = await reserveCredits(
        request(userId, operation)
    );

    return {
        userId,
        requestId: reservation.requestId
    };
}

async function assertBalance(userId, used, reserved) {
    const rows = await getUsage(userId);

    assert.equal(rows.length, 1);
    assert.equal(rows[0].used_credits, used);
    assert.equal(rows[0].reserved_credits, reserved);
}

async function countStories(userId) {
    const [rows] = await pool.execute(`
        SELECT COUNT(*) AS total
        FROM ai_stories
        WHERE user_id = ?
    `, [userId]);

    return Number(rows[0].total);
}

test("starts processing successfully", async () => {
    const input = await prepare();
    const result = await startProcessing(input);

    assert.equal(result.started, true);
    assert.equal(result.status, "processing");
    await assertBalance(input.userId, 0, 3);
});

test("duplicate processing starts only once", async () => {
    const input = await prepare();

    const results = await Promise.all([
        startProcessing(input),
        startProcessing(input)
    ]);

    assert.equal(
        results.filter(result => result.started).length,
        1
    );
});

test("failed generation releases credits", async () => {
    const input = await prepare();

    await startProcessing(input);

    const result = await releaseCredits({
        ...input,
        failureCode: "PROVIDER_FAILED"
    });

    assert.equal(result.released, true);
    assert.equal(result.refundedCredits, 3);
    assert.equal(result.status, "failed");

    await assertBalance(input.userId, 0, 0);
});

test("duplicate refunds release credits once", async () => {
    const input = await prepare();

    const refund = {
        ...input,
        failureCode: "PROVIDER_TIMEOUT"
    };

    const results = await Promise.all([
        releaseCredits(refund),
        releaseCredits(refund)
    ]);

    assert.equal(
        results.filter(result => result.released).length,
        1
    );

    await assertBalance(input.userId, 0, 0);
});

test("cancelled generation releases credits", async () => {
    const input = await prepare();

    const result = await releaseCredits({
        ...input,
        failureCode: "GENERATION_CANCELLED",
        cancelled: true
    });

    assert.equal(result.status, "cancelled");
    await assertBalance(input.userId, 0, 0);
});

test("normal story is saved and charged", async () => {
    const input = await prepare();

    await startProcessing(input);

    const result = await completeGeneration({
        ...input,
        story: sampleStory()
    });

    assert.equal(result.completed, true);
    assert.equal(result.chargedCredits, 3);
    assert.equal(result.creditStatus, "charged");

    await assertBalance(input.userId, 3, 0);
    assert.equal(await countStories(input.userId), 1);

    const [rows] = await pool.execute(`
        SELECT
            s.visibility,
            s.story_type,
            s.story_length,
            c.chapter_number,
            c.is_ending,
            settings.max_chapters
        FROM ai_stories s
        JOIN story_chapters c ON c.story_id = s.id
        JOIN story_settings settings
            ON settings.story_id = s.id
        WHERE s.id = ?
    `, [result.storyId]);

    assert.equal(rows.length, 1);
    assert.equal(rows[0].visibility, "private");
    assert.equal(rows[0].story_type, "normal");
    assert.equal(rows[0].story_length, "long");
    assert.equal(rows[0].chapter_number, 1);
    assert.equal(rows[0].is_ending, 1);
    assert.equal(rows[0].max_chapters, 1);
});

test("interactive story saves three choices", async () => {
    const input = await prepare("interactive_start");

    await startProcessing(input);

    const result = await completeGeneration({
        ...input,
        story: sampleStory(true)
    });

    const [rows] = await pool.execute(`
        SELECT choice_text, display_order
        FROM story_choices
        WHERE story_id = ?
        ORDER BY display_order
    `, [result.storyId]);

    assert.equal(rows.length, 3);

    assert.deepEqual(
        rows.map(row => row.display_order),
        [1, 2, 3]
    );

    await assertBalance(input.userId, 1, 0);
});

test("simultaneous success charges only once", async () => {
    const input = await prepare();

    await startProcessing(input);

    const payload = {
        ...input,
        story: sampleStory()
    };

    const results = await Promise.all([
        completeGeneration(payload),
        completeGeneration(payload)
    ]);

    assert.equal(
        results.filter(result => result.completed).length,
        1
    );

    assert.equal(
        results[0].storyId,
        results[1].storyId
    );

    await assertBalance(input.userId, 3, 0);
    assert.equal(await countStories(input.userId), 1);
});

test("charged request cannot be refunded", async () => {
    const input = await prepare();

    await startProcessing(input);

    await completeGeneration({
        ...input,
        story: sampleStory()
    });

    await assert.rejects(
        releaseCredits({
            ...input,
            failureCode: "PROVIDER_FAILED"
        }),
        { code: "AI_REQUEST_ALREADY_CHARGED" }
    );

    await assertBalance(input.userId, 3, 0);
});

test("released request cannot be charged", async () => {
    const input = await prepare();

    await startProcessing(input);

    await releaseCredits({
        ...input,
        failureCode: "PROVIDER_FAILED"
    });

    await assert.rejects(
        completeGeneration({
            ...input,
            story: sampleStory()
        }),
        { code: "INVALID_REQUEST_STATE" }
    );

    await assertBalance(input.userId, 0, 0);
    assert.equal(await countStories(input.userId), 0);
});

test("another user cannot settle the request", async () => {
    const input = await prepare();
    const otherUser = await createUser();

    await assert.rejects(
        startProcessing({
            ...input,
            userId: otherUser
        }),
        { code: "AI_REQUEST_NOT_FOUND" }
    );

    await assert.rejects(
        releaseCredits({
            ...input,
            userId: otherUser,
            failureCode: "PROVIDER_FAILED"
        }),
        { code: "AI_REQUEST_NOT_FOUND" }
    );

    await assert.rejects(
        completeGeneration({
            ...input,
            userId: otherUser,
            story: sampleStory()
        }),
        { code: "AI_REQUEST_NOT_FOUND" }
    );

    await assertBalance(input.userId, 0, 3);
});

test("invalid story does not consume credits", async () => {
    const input = await prepare();

    await startProcessing(input);

    await assert.rejects(
        completeGeneration({
            ...input,
            story: {
                ...sampleStory(),
                title: ""
            }
        }),
        { code: "INVALID_STORY_DATA" }
    );

    await assertBalance(input.userId, 0, 3);
    assert.equal(await countStories(input.userId), 0);

    await releaseCredits({
        ...input,
        failureCode: "INVALID_AI_RESPONSE"
    });

    await assertBalance(input.userId, 0, 0);
});

test("reserved request cannot succeed before processing", async () => {
    const input = await prepare();

    await assert.rejects(
        completeGeneration({
            ...input,
            story: sampleStory()
        }),
        { code: "INVALID_REQUEST_STATE" }
    );

    await assertBalance(input.userId, 0, 3);
});

test("suspended user cannot complete generation", async () => {
    const input = await prepare();

    await startProcessing(input);

    await pool.execute(`
        UPDATE users
        SET status = 'suspended'
        WHERE id = ?
    `, [input.userId]);

    await assert.rejects(
        completeGeneration({
            ...input,
            story: sampleStory()
        }),
        { code: "AI_USER_INELIGIBLE" }
    );

    await releaseCredits({
        ...input,
        failureCode: "USER_INELIGIBLE"
    });

    await assertBalance(input.userId, 0, 0);
    assert.equal(await countStories(input.userId), 0);
});

test("unexpired reservation cannot be expired early", async () => {
    const input = await prepare();

    await assert.rejects(
        releaseCredits({
            ...input,
            failureCode: "RESERVATION_EXPIRED"
        }),
        { code: "AI_RESERVATION_NOT_EXPIRED" }
    );

    await assertBalance(input.userId, 0, 3);
});

async function expireRequest(input) {
    await pool.execute(`
        UPDATE ai_generation_requests
        SET reserved_at =
                UTC_TIMESTAMP() - INTERVAL 10 MINUTE,
            reservation_expires_at =
                UTC_TIMESTAMP() - INTERVAL 5 MINUTE
        WHERE id = ? AND user_id = ?
    `, [input.requestId, input.userId]);
}

test("expired reservation cannot start", async () => {
    const input = await prepare();

    await expireRequest(input);

    await assert.rejects(
        startProcessing(input),
        { code: "AI_RESERVATION_EXPIRED" }
    );

    await assertBalance(input.userId, 0, 3);
});

test("expired reservation releases credits", async () => {
    const input = await prepare();

    await expireRequest(input);

    const result = await releaseCredits({
        ...input,
        failureCode: "RESERVATION_EXPIRED"
    });

    assert.equal(result.released, true);
    assert.equal(result.refundedCredits, 3);

    await assertBalance(input.userId, 0, 0);
});

test("late AI result cannot charge expired request", async () => {
    const input = await prepare();

    await startProcessing(input);
    await expireRequest(input);

    await assert.rejects(
        completeGeneration({
            ...input,
            story: sampleStory()
        }),
        { code: "AI_RESERVATION_EXPIRED" }
    );

    assert.equal(await countStories(input.userId), 0);
    await assertBalance(input.userId, 0, 3);

    await releaseCredits({
        ...input,
        failureCode: "RESERVATION_EXPIRED"
    });

    await assertBalance(input.userId, 0, 0);
});

test("late result cannot revive refunded request", async () => {
    const input = await prepare();

    await startProcessing(input);
    await expireRequest(input);

    await releaseCredits({
        ...input,
        failureCode: "RESERVATION_EXPIRED"
    });

    await assert.rejects(
        completeGeneration({
            ...input,
            story: sampleStory()
        }),
        { code: "INVALID_REQUEST_STATE" }
    );

    await assertBalance(input.userId, 0, 0);
    assert.equal(await countStories(input.userId), 0);
});

test("success and refund cannot both settle", async () => {
    const input = await prepare();

    await startProcessing(input);

    const results = await Promise.allSettled([
        completeGeneration({
            ...input,
            story: sampleStory()
        }),
        releaseCredits({
            ...input,
            failureCode: "PROVIDER_FAILED"
        })
    ]);

    assert.equal(
        results.filter(r => r.status === "fulfilled").length,
        1
    );

    const [usage] = await getUsage(input.userId);

    assert.equal(usage.reserved_credits, 0);
    assert.ok([0, 3].includes(usage.used_credits));

    assert.equal(
        await countStories(input.userId),
        usage.used_credits === 3 ? 1 : 0
    );

    const [requests] = await pool.execute(`
        SELECT status, credit_status
        FROM ai_generation_requests
        WHERE id = ? AND user_id = ?
    `, [input.requestId, input.userId]);

    assert.equal(
        requests[0].credit_status,
        usage.used_credits === 3
            ? "charged"
            : "released"
    );

    assert.equal(
        requests[0].status,
        usage.used_credits === 3
            ? "succeeded"
            : "failed"
    );
});

test("refunded user can start another generation", async () => {
    const input = await prepare();

    await releaseCredits({
        ...input,
        failureCode: "PROVIDER_FAILED"
    });

    const second = await reserveCredits(
        request(input.userId, "normal_medium")
    );

    assert.equal(second.created, true);
    assert.notEqual(second.requestId, input.requestId);

    await assertBalance(input.userId, 0, 2);
});

test("charged user can generate using remaining credits", async () => {
    const input = await prepare();

    await startProcessing(input);

    await completeGeneration({
        ...input,
        story: sampleStory()
    });

    const second = await reserveCredits(
        request(input.userId, "normal_medium")
    );

    assert.equal(second.availableCredits, 5);

    await assertBalance(input.userId, 3, 2);
});

test("invalid failure code is rejected", async () => {
    const input = await prepare();

    await assert.rejects(
        releaseCredits({
            ...input,
            failureCode: "UNRECOGNIZED_ERROR"
        }),
        { code: "INVALID_FAILURE_CODE" }
    );

    await assertBalance(input.userId, 0, 3);
});

test("duplicate interactive choices are rejected", async () => {
    const input = await prepare("interactive_start");

    await startProcessing(input);

    await assert.rejects(
        completeGeneration({
            ...input,
            story: {
                ...sampleStory(true),
                choices: ["Open", "open", "Leave"]
            }
        }),
        { code: "INVALID_STORY_CHOICES" }
    );

    assert.equal(await countStories(input.userId), 0);
    await assertBalance(input.userId, 0, 1);
});

test("continuation without required data cannot create new story", async () => {
    const input = await prepare("continue_chapter");

    await startProcessing(input);

    await assert.rejects(
        completeGeneration({
            ...input,
            story: sampleStory()
        }),
        { code: "INVALID_CONTINUATION_DATA" }
    );

    assert.equal(await countStories(input.userId), 0);
    await assertBalance(input.userId, 0, 1);
});

async function preparePreviousDay() {
    const userId = await createUser();
    const input = request(userId, "normal_long");

    await pool.execute(`
        INSERT INTO ai_daily_usage (
            user_id,
            usage_date,
            credit_limit,
            used_credits,
            reserved_credits
        )
        VALUES (
            ?,
            DATE(UTC_TIMESTAMP() + INTERVAL 330 MINUTE)
                - INTERVAL 1 DAY,
            10, 0, 3
        )
    `, [userId]);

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
            started_at,
            reservation_expires_at
        )
        SELECT
            user_id,
            id,
            usage_date,
            ?, ?,
            'normal_long',
            3,
            'processing',
            'reserved',
            UTC_TIMESTAMP() - INTERVAL 1 MINUTE,
            UTC_TIMESTAMP() - INTERVAL 1 MINUTE,
            UTC_TIMESTAMP() + INTERVAL 4 MINUTE
        FROM ai_daily_usage
        WHERE user_id = ?
    `, [
        input.idempotencyKey,
        input.requestHash,
        userId
    ]);

    await pool.execute(`
        INSERT INTO ai_daily_usage (
            user_id,
            usage_date,
            credit_limit,
            used_credits,
            reserved_credits
        )
        VALUES (
            ?,
            DATE(UTC_TIMESTAMP() + INTERVAL 330 MINUTE),
            10, 0, 0
        )
    `, [userId]);

    const [rows] = await pool.execute(`
        SELECT CAST(id AS CHAR) AS id
        FROM ai_generation_requests
        WHERE user_id = ?
    `, [userId]);

    return {
        userId,
        requestId: rows[0].id
    };
}

async function getOrderedBalances(userId) {
    const [rows] = await pool.execute(`
        SELECT used_credits, reserved_credits
        FROM ai_daily_usage
        WHERE user_id = ?
        ORDER BY usage_date
    `, [userId]);

    return rows.map(row => [
        row.used_credits,
        row.reserved_credits
    ]);
}

test("previous-day success charges original balance", async () => {
    const input = await preparePreviousDay();

    await completeGeneration({
        ...input,
        story: sampleStory()
    });

    assert.deepEqual(
        await getOrderedBalances(input.userId),
        [[3, 0], [0, 0]]
    );

    assert.equal(
        await countStories(input.userId),
        1
    );
});

test("previous-day refund restores original balance", async () => {
    const input = await preparePreviousDay();

    await releaseCredits({
        ...input,
        failureCode: "PROVIDER_FAILED"
    });

    assert.deepEqual(
        await getOrderedBalances(input.userId),
        [[0, 0], [0, 0]]
    );
});

test("previous-day settlement unlocks today's credits", async () => {
    const input = await preparePreviousDay();

    await completeGeneration({
        ...input,
        story: sampleStory()
    });

    const next = await reserveCredits(
        request(input.userId, "normal_long")
    );

    assert.equal(next.availableCredits, 7);

    assert.deepEqual(
        await getOrderedBalances(input.userId),
        [[3, 0], [0, 3]]
    );
});

test("story and charge roll back after partial database writes", async (t) => {
    const input = await prepare();

    await startProcessing(input);

    const originalGetConnection =
        pool.getConnection.bind(pool);

    let injected = false;
    let storyInserted = false;
    let chapterInserted = false;
    let creditsUpdated = false;

    const mock = t.mock.method(
        pool,
        "getConnection",
        async () => {
            const connection =
                await originalGetConnection();

            return new Proxy(connection, {
                get(target, property) {
                    if (property === "execute") {
                        return async (sql, params) => {
                            if (
                                /UPDATE\s+ai_generation_requests/i
                                    .test(sql) &&
                                /status\s*=\s*'succeeded'/i
                                    .test(sql)
                            ) {
                                injected = true;

                                // Cause a real SQL error on
                                // this transaction connection.
                                return target.execute(
                                    "SELECT FROM"
                                );
                            }

                            const result =
                                await target.execute(
                                    sql, params
                                );

                            if (
                                /INSERT INTO ai_stories/i
                                    .test(sql)
                            ) {
                                storyInserted = true;
                            }

                            if (
                                /INSERT INTO story_chapters/i
                                    .test(sql)
                            ) {
                                chapterInserted = true;
                            }

                            if (
                                /UPDATE ai_daily_usage/i
                                    .test(sql)
                            ) {
                                creditsUpdated = true;
                            }

                            return result;
                        };
                    }

                    const value = Reflect.get(
                        target, property, target
                    );

                    return typeof value === "function"
                        ? value.bind(target)
                        : value;
                }
            });
        }
    );

    try {
        await assert.rejects(
            completeGeneration({
                ...input,
                story: sampleStory()
            }),
            { code: "ER_PARSE_ERROR" }
        );
    } finally {
        mock.mock.restore();
    }

    assert.equal(injected, true);
    assert.equal(storyInserted, true);
    assert.equal(chapterInserted, true);
    assert.equal(creditsUpdated, true);

    // All partial writes must have rolled back.
    assert.equal(
        await countStories(input.userId),
        0
    );

    await assertBalance(input.userId, 0, 3);

    const [rows] = await pool.execute(`
        SELECT
            status,
            credit_status,
            story_id,
            result_chapter_id
        FROM ai_generation_requests
        WHERE id = ? AND user_id = ?
    `, [input.requestId, input.userId]);

    assert.equal(rows[0].status, "processing");
    assert.equal(rows[0].credit_status, "reserved");
    assert.equal(rows[0].story_id, null);
    assert.equal(rows[0].result_chapter_id, null);

    // Refund only after the rollback is confirmed.
    await releaseCredits({
        ...input,
        failureCode: "STORY_SAVE_FAILED"
    });

    await assertBalance(input.userId, 0, 0);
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
                            DELETE FROM story_choices
                            WHERE story_id IN (
                                SELECT id FROM ai_stories
                                WHERE user_id = ?
                            )
                        `, [fixture.userId]);

                        await connection.execute(`
                            DELETE FROM story_chapters
                            WHERE story_id IN (
                                SELECT id FROM ai_stories
                                WHERE user_id = ?
                            )
                        `, [fixture.userId]);

                        await connection.execute(`
                            DELETE FROM ai_stories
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



