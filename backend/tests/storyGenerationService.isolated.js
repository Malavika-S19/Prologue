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



const {
    createStoryGenerationService
} = require("../services/ai/storyGenerationService");

function generationRequest(userId, overrides = {}) {
    return {
        userId,
        idempotencyKey: crypto.randomUUID(),
        input: {
            storyType: "normal",
            genre: "fantasy",
            mood: "happy",
            length: "short",
            language: "en",
            ...overrides
        }
    };
}

function sampleResponse(input) {
    return {
        title: "The Hidden Library",
        description: "Temporary integration test story.",
        chapterTitle: "The Secret Door",
        content: "A reader discovers a hidden library.",
        contextSummary: "The reader finds a secret door.",
        language: input.language,
        length: input.length,
        choices: input.storyType === "interactive"
            ? [
                "Open the door",
                "Call a friend",
                "Explore the stairs"
            ]
            : []
    };
}

function makeError(code) {
    return Object.assign(new Error(code), { code });
}

function setup(input, overrides = {}) {
    let providerCalls = 0;

    const service = createStoryGenerationService({
        getAIConfig: () => ({
            enabled: true
        }),

        generateAIText: async () => {
            providerCalls++;

            return {
                text: JSON.stringify(
                    sampleResponse(input)
                )
            };
        },

        ...overrides
    });

    return {
        service,
        providerCalls: () => providerCalls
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

async function getGenerationRequest(userId, key) {
    const [rows] = await pool.execute(`
        SELECT
            CAST(id AS CHAR) AS id,
            status,
            credit_status,
            failure_code,
            CAST(story_id AS CHAR) AS story_id,
            CAST(result_chapter_id AS CHAR) AS chapter_id
        FROM ai_generation_requests
        WHERE user_id = ?
          AND idempotency_key = ?
    `, [userId, key]);

    assert.equal(rows.length, 1);

    return rows[0];
}

async function assertSavedStory(userId, result, length) {
    const [rows] = await pool.execute(`
        SELECT
            s.title,
            s.story_length,
            s.visibility,
            c.chapter_number,
            c.is_ending
        FROM ai_stories s
        JOIN story_chapters c
          ON c.story_id = s.id
        WHERE s.user_id = ?
          AND s.id = ?
          AND c.id = ?
    `, [
        userId,
        result.storyId,
        result.chapterId
    ]);

    assert.equal(rows.length, 1);
    assert.equal(rows[0].title, "The Hidden Library");
    assert.equal(rows[0].story_length, length);
    assert.equal(rows[0].visibility, "private");
    assert.equal(rows[0].chapter_number, 1);

    return rows[0];
}

for (const [length, cost] of [
    ["short", 1],
    ["medium", 2],
    ["long", 3]
]) {
    test(`successful ${length} generation charges ${cost} credits`, async () => {
        const userId = await createUser();

        const req = generationRequest(
            userId,
            { length }
        );

        const ctx = setup(req.input);

        const result =
            await ctx.service.generateStory(req);

        assert.equal(result.status, "succeeded");
        assert.equal(result.creditStatus, "charged");
        assert.equal(result.chargedCredits, cost);
        assert.equal(ctx.providerCalls(), 1);

        await assertBalance(userId, cost, 0);

        assert.equal(await countStories(userId), 1);

        const saved = await assertSavedStory(
            userId,
            result,
            length
        );

        assert.equal(Number(saved.is_ending), 1);

        const record = await getGenerationRequest(
            userId,
            req.idempotencyKey
        );

        assert.equal(record.status, "succeeded");
        assert.equal(record.credit_status, "charged");
        assert.equal(record.story_id, result.storyId);
        assert.equal(record.chapter_id, result.chapterId);
    });
}

test("interactive generation saves three choices", async () => {
    const userId = await createUser();

    const req = generationRequest(userId, {
        storyType: "interactive",
        length: "medium"
    });

    const ctx = setup(req.input);

    const result =
        await ctx.service.generateStory(req);

    assert.equal(result.status, "succeeded");
    assert.equal(result.chargedCredits, 1);

    await assertBalance(userId, 1, 0);

    const saved = await assertSavedStory(
        userId,
        result,
        "medium"
    );

    assert.equal(Number(saved.is_ending), 0);

    const [choices] = await pool.execute(`
        SELECT choice_text, display_order
        FROM story_choices
        WHERE story_id = ?
          AND chapter_id = ?
        ORDER BY display_order
    `, [result.storyId, result.chapterId]);

    assert.deepEqual(
        choices.map(row => row.choice_text),
        sampleResponse(req.input).choices
    );

    assert.deepEqual(
        choices.map(row => row.display_order),
        [1, 2, 3]
    );
});

test("provider failure refunds actual reserved credits", async () => {
    const userId = await createUser();
    const req = generationRequest(userId);

    const ctx = setup(req.input, {
        generateAIText: async () => {
            await assertBalance(userId, 0, 1);

            throw makeError("PROVIDER_TIMEOUT");
        }
    });

    const result =
        await ctx.service.generateStory(req);

    assert.equal(result.status, "failed");
    assert.equal(result.creditStatus, "released");
    assert.equal(result.failureCode, "PROVIDER_TIMEOUT");
    assert.equal(result.refundedCredits, 1);

    await assertBalance(userId, 0, 0);

    assert.equal(await countStories(userId), 0);

    const record = await getGenerationRequest(
        userId,
        req.idempotencyKey
    );

    assert.equal(record.status, "failed");
    assert.equal(record.credit_status, "released");
    assert.equal(record.story_id, null);
});

test("invalid AI response refunds without saving story", async () => {
    const userId = await createUser();
    const req = generationRequest(userId);

    const ctx = setup(req.input, {
        generateAIText: async () => ({
            text: "Invalid JSON"
        })
    });

    const result =
        await ctx.service.generateStory(req);

    assert.equal(result.failureCode, "INVALID_AI_RESPONSE");
    assert.equal(result.creditStatus, "released");

    await assertBalance(userId, 0, 0);

    assert.equal(await countStories(userId), 0);
});

test("duplicate successful request is charged only once", async () => {
    const userId = await createUser();
    const req = generationRequest(userId);
    const ctx = setup(req.input);

    const first =
        await ctx.service.generateStory(req);

    const second =
        await ctx.service.generateStory(req);

    assert.equal(second.duplicate, true);
    assert.equal(second.storyId, first.storyId);
    assert.equal(ctx.providerCalls(), 1);

    await assertBalance(userId, 1, 0);

    assert.equal(await countStories(userId), 1);
    assert.equal(await getRequestCount(userId), 1);
});

test("concurrent duplicate requests call AI only once", async () => {
    const userId = await createUser();
    const req = generationRequest(userId);
    const ctx = setup(req.input);

    const results = await Promise.all([
        ctx.service.generateStory(req),
        ctx.service.generateStory(req)
    ]);

    assert.equal(
        results.filter(result => result.duplicate).length,
        1
    );

    assert.equal(ctx.providerCalls(), 1);

    await assertBalance(userId, 1, 0);

    assert.equal(await countStories(userId), 1);
    assert.equal(await getRequestCount(userId), 1);
});

test("different concurrent requests cannot both reserve", async () => {
    const userId = await createUser();

    const first = generationRequest(userId);
    const second = generationRequest(userId);

    let enterProvider;
    let releaseProvider;

    const entered = new Promise(resolve => {
        enterProvider = resolve;
    });

    const gate = new Promise(resolve => {
        releaseProvider = resolve;
    });

    let calls = 0;

    const ctx = setup(first.input, {
        generateAIText: async () => {
            calls++;
            enterProvider();

            await gate;

            return {
                text: JSON.stringify(
                    sampleResponse(first.input)
                )
            };
        }
    });

    const running = ctx.service.generateStory(first);

    try {
        await Promise.race([
            entered,
            running.then(() => {
                throw new Error(
                    "Generation finished before provider gate"
                );
            })
        ]);

        await assert.rejects(
            () => ctx.service.generateStory(second),
            { code: "AI_GENERATION_IN_PROGRESS" }
        );
    } finally {
        releaseProvider();
        await running;
    }

    assert.equal(calls, 1);
    assert.equal(await getRequestCount(userId), 1);

    await assertBalance(userId, 1, 0);
});

test("insufficient credits prevent provider invocation", async () => {
    const userId = await createUser();

    for (const length of [
        "long", "long", "long", "short"
    ]) {
        const req = generationRequest(
            userId,
            { length }
        );

        const ctx = setup(req.input);

        const result =
            await ctx.service.generateStory(req);

        assert.equal(result.status, "succeeded");
    }

    await assertBalance(userId, 10, 0);

    const req = generationRequest(userId);
    const ctx = setup(req.input);

    await assert.rejects(
        () => ctx.service.generateStory(req),
        { code: "INSUFFICIENT_AI_CREDITS" }
    );

    assert.equal(ctx.providerCalls(), 0);
    assert.equal(await getRequestCount(userId), 4);
    assert.equal(await countStories(userId), 4);

    await assertBalance(userId, 10, 0);
});

test("manual retry after failure succeeds with new key", async () => {
    const userId = await createUser();
    const first = generationRequest(userId);

    const failing = setup(first.input, {
        generateAIText: async () => {
            throw makeError("PROVIDER_TIMEOUT");
        }
    });

    const failed =
        await failing.service.generateStory(first);

    assert.equal(failed.creditStatus, "released");

    await assertBalance(userId, 0, 0);

    const second = generationRequest(userId);
    const retry = setup(second.input);

    const result =
        await retry.service.generateStory(second);

    assert.equal(result.status, "succeeded");
    assert.equal(retry.providerCalls(), 1);

    await assertBalance(userId, 1, 0);

    assert.equal(await countStories(userId), 1);
    assert.equal(await getRequestCount(userId), 2);
});

test("expired reservation is released without saving", async () => {
    const userId = await createUser();
    const req = generationRequest(userId);

    const ctx = setup(req.input, {
        generateAIText: async () => {
            const record = await getGenerationRequest(
                userId,
                req.idempotencyKey
            );

            await pool.execute(`
                UPDATE ai_generation_requests
                SET reserved_at =
                        UTC_TIMESTAMP() - INTERVAL 10 MINUTE,
                    started_at =
                        UTC_TIMESTAMP() - INTERVAL 9 MINUTE,
                    reservation_expires_at =
                        UTC_TIMESTAMP() - INTERVAL 5 MINUTE
                WHERE id = ?
                  AND user_id = ?
            `, [record.id, userId]);

            return {
                text: JSON.stringify(
                    sampleResponse(req.input)
                )
            };
        }
    });

    const result =
        await ctx.service.generateStory(req);

    assert.equal(result.failureCode, "RESERVATION_EXPIRED");
    assert.equal(result.creditStatus, "released");

    await assertBalance(userId, 0, 0);

    assert.equal(await countStories(userId), 0);
});

test("uncertain settlement preserves reservation", async () => {
    const userId = await createUser();
    const req = generationRequest(userId);

    const ctx = setup(req.input, {
        completeGeneration: async () => {
            throw makeError("ECONNRESET");
        }
    });

    await assert.rejects(
        () => ctx.service.generateStory(req),
        { code: "AI_SETTLEMENT_RECONCILIATION_REQUIRED" }
    );

    const record = await getGenerationRequest(
        userId,
        req.idempotencyKey
    );

    assert.equal(record.status, "processing");
    assert.equal(record.credit_status, "reserved");

    await assertBalance(userId, 0, 1);

    assert.equal(await countStories(userId), 0);

    // The injected error occurred before settlement.
    // Refund only after verifying database state.
    await releaseCredits({
        userId,
        requestId: record.id,
        failureCode: "STORY_SAVE_FAILED"
    });

    await assertBalance(userId, 0, 0);
});

test("disabled generation creates no database records", async () => {
    const userId = await createUser();
    const req = generationRequest(userId);

    const ctx = setup(req.input, {
        getAIConfig: () => ({
            enabled: false
        })
    });

    await assert.rejects(
        () => ctx.service.generateStory(req),
        { code: "AI_GENERATION_DISABLED" }
    );

    assert.equal(ctx.providerCalls(), 0);
    assert.equal(await getRequestCount(userId), 0);
    assert.equal(await countStories(userId), 0);
    assert.equal((await getUsage(userId)).length, 0);
});

test.after(async () => {
    try {
        if (safeConnection) {
            const {
                cleanupPublicationFixtures
            } = require("./publicationFixtureCleanup");

            await cleanupPublicationFixtures(
                pool, fixtures
            );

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
                            DELETE FROM story_reading_history
                            WHERE user_id = ?
                        `, [fixture.userId]);

                        await connection.execute(`
                            DELETE FROM story_reading_progress
                            WHERE user_id = ?
                        `, [fixture.userId]);

                        await connection.execute(`
                            DELETE FROM user_sessions
                            WHERE user_id = ?
                        `, [fixture.userId]);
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

                        const [chapters] = await connection.execute(`
                            SELECT CAST(id AS CHAR) AS id
                            FROM story_chapters
                            WHERE story_id IN (
                                SELECT id FROM ai_stories
                                WHERE user_id = ?
                            )
                            ORDER BY chapter_number DESC
                        `, [fixture.userId]);

                        for (const chapter of chapters) {
                            await connection.execute(`
                                DELETE FROM story_chapters
                                WHERE id = ?
                            `, [chapter.id]);
                        }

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





const {
    generateAIText: loggedGenerateAIText
} = require("../services/ai/aiProviderService");

const {
    startProviderAttempt,
    finishProviderAttempt
} = require("../models/aiProviderAttemptModel");

async function getAttempts(requestId) {
    const [rows] = await pool.execute(`
        SELECT
            attempt_number,
            provider,
            model_name,
            status,
            input_tokens,
            output_tokens,
            http_status,
            error_code,
            completed_at
        FROM ai_provider_attempts
        WHERE request_id = ?
        ORDER BY attempt_number
    `, [requestId]);

    return rows;
}

function setupDatabaseLogging(req, mode = "success") {
    let calls = 0;

    const service = createStoryGenerationService({
        getAIConfig: () => ({
            enabled: true,
            timeout: 1000,

            gemini: {
                apiKey: "mock-key",
                model: "gemini-helium"
            },

            groq: {
                apiKey: "mock-key",
                model: "openai/gpt-oss-120b"
            }
        }),

        finishProviderAttempt: async data => {
            if (mode === "logging-failure") {
                throw makeError("ECONNRESET");
            }

            return finishProviderAttempt(data);
        },

        generateAIText: async (prompt, options) => {
            return loggedGenerateAIText(prompt, {
                ...options,

                fetchFn: async () => {
                    calls++;

                    const record =
                        await getGenerationRequest(
                            req.userId,
                            req.idempotencyKey
                        );

                    const attempts =
                        await getAttempts(record.id);

                    assert.equal(attempts.length, calls);
                    assert.equal(
                        attempts.at(-1).status,
                        "started"
                    );

                    if (
                        mode === "fallback" &&
                        calls === 1
                    ) {
                        return {
                            ok: false,
                            status: 429,
                            json: async () => ({})
                        };
                    }

                    const text = JSON.stringify(
                        sampleResponse(req.input)
                    );

                    if (calls === 2) {
                        return {
                            ok: true,
                            status: 200,

                            json: async () => ({
                                choices: [{
                                    finish_reason: "stop",
                                    message: {
                                        content: text
                                    }
                                }],

                                usage: {
                                    prompt_tokens: 10,
                                    completion_tokens: 20
                                }
                            })
                        };
                    }

                    return {
                        ok: true,
                        status: 200,

                        json: async () => ({
                            candidates: [{
                                finishReason:
                                    mode === "safety"
                                        ? "SAFETY"
                                        : "STOP",

                                content: {
                                    parts: [{ text }]
                                }
                            }],

                            usageMetadata: {
                                promptTokenCount: 10,
                                candidatesTokenCount: 20
                            }
                        })
                    };
                }
            });
        }
    });

    return {
        service,
        calls: () => calls
    };
}

test("Database logging: successful generation", async () => {
    const userId = await createUser();
    const req = generationRequest(userId);
    const ctx = setupDatabaseLogging(req);

    const result =
        await ctx.service.generateStory(req);

    assert.equal(result.status, "succeeded");
    assert.equal(result.creditStatus, "charged");
    assert.equal(ctx.calls(), 1);

    const attempts =
        await getAttempts(result.requestId);

    assert.equal(attempts.length, 1);

    const row = attempts[0];

    assert.equal(row.attempt_number, 1);
    assert.equal(row.provider, "gemini");
    assert.equal(row.model_name, "gemini-helium");
    assert.equal(row.status, "succeeded");
    assert.equal(row.input_tokens, 10);
    assert.equal(row.output_tokens, 20);
    assert.equal(row.http_status, 200);
    assert.equal(row.error_code, null);
    assert.ok(row.completed_at);

    await assertBalance(userId, 1, 0);
    assert.equal(await countStories(userId), 1);
});

test("Database logging: Gemini to Groq fallback", async () => {
    const userId = await createUser();
    const req = generationRequest(userId);

    const ctx = setupDatabaseLogging(
        req,
        "fallback"
    );

    const result =
        await ctx.service.generateStory(req);

    assert.equal(result.status, "succeeded");
    assert.equal(ctx.calls(), 2);

    const attempts =
        await getAttempts(result.requestId);

    assert.deepEqual(
        attempts.map(row => row.provider),
        ["gemini", "groq"]
    );

    assert.deepEqual(
        attempts.map(row => row.status),
        ["rate_limited", "succeeded"]
    );

    assert.equal(attempts[0].error_code, "RATE_LIMITED");
    assert.equal(attempts[0].http_status, 429);
    assert.equal(attempts[1].http_status, 200);

    await assertBalance(userId, 1, 0);
    assert.equal(await countStories(userId), 1);
});

test("Database logging: safety refusal refunds credits", async () => {
    const userId = await createUser();
    const req = generationRequest(userId);

    const ctx = setupDatabaseLogging(
        req,
        "safety"
    );

    const result =
        await ctx.service.generateStory(req);

    assert.equal(result.status, "failed");
    assert.equal(result.creditStatus, "released");
    assert.equal(ctx.calls(), 1);

    const attempts =
        await getAttempts(result.requestId);

    assert.equal(attempts.length, 1);
    assert.equal(attempts[0].status, "safety_refused");
    assert.equal(attempts[0].error_code, "SAFETY_REFUSAL");

    await assertBalance(userId, 0, 0);
    assert.equal(await countStories(userId), 0);
});

test("Database logging: duplicate attempt prevented", async () => {
    const userId = await createUser();

    const reservation =
        await reserveCredits(request(userId));

    const requestId = reservation.requestId;

    await startProcessing({
        userId,
        requestId
    });

    const data = {
        userId,
        requestId,
        attemptNumber: 1,
        provider: "gemini",
        model: "gemini-helium"
    };

    const results = await Promise.allSettled([
        startProviderAttempt(data),
        startProviderAttempt(data)
    ]);

    assert.equal(
        results.filter(
            item => item.status === "fulfilled"
        ).length,
        1
    );

    const rejected = results.find(
        item => item.status === "rejected"
    );

    assert.equal(
        rejected.reason.code,
        "AI_PROVIDER_ATTEMPT_ALREADY_EXISTS"
    );

    const attempts = await getAttempts(requestId);

    assert.equal(attempts.length, 1);
    assert.equal(attempts[0].status, "started");

    await assertBalance(userId, 0, 1);
});

test("Database logging: failure preserves reservation", async () => {
    const userId = await createUser();
    const req = generationRequest(userId);

    const ctx = setupDatabaseLogging(
        req,
        "logging-failure"
    );

    await assert.rejects(
        ctx.service.generateStory(req),
        {
            code: "AI_PROVIDER_LOGGING_RECONCILIATION_REQUIRED"
        }
    );

    const record = await getGenerationRequest(
        userId,
        req.idempotencyKey
    );

    assert.equal(record.status, "processing");
    assert.equal(record.credit_status, "reserved");

    const attempts =
        await getAttempts(record.id);

    assert.equal(attempts.length, 1);
    assert.equal(attempts[0].status, "started");

    assert.equal(ctx.calls(), 1);

    await assertBalance(userId, 0, 1);
    assert.equal(await countStories(userId), 0);

    const duplicate =
        await ctx.service.generateStory(req);

    assert.equal(duplicate.duplicate, true);
    assert.equal(ctx.calls(), 1);
});



async function createInteractiveFixture() {
    const userId = await createUser();

    const req = generationRequest(userId, {
        storyType: "interactive",
        length: "short"
    });

    const { service } = setup(req.input);

    const root = await service.generateStory(req);

    assert.equal(root.status, "succeeded");
    assert.equal(root.chargedCredits, 1);

    return {
        userId,
        storyId: root.storyId,
        chapterId: root.chapterId
    };
}

async function continuationChoices(storyId, chapterId) {
    const [rows] = await pool.execute(`
        SELECT
            CAST(id AS CHAR) AS id,
            CAST(next_chapter_id AS CHAR) AS nextChapterId,
            choice_text
        FROM story_choices
        WHERE story_id = ?
          AND chapter_id = ?
        ORDER BY display_order
    `, [storyId, chapterId]);

    return rows;
}

async function continuationChapter(storyId, chapterId) {
    const [rows] = await pool.execute(`
        SELECT
            CAST(id AS CHAR) AS id,
            CAST(parent_chapter_id AS CHAR) AS parentId,
            chapter_number,
            is_ending,
            content
        FROM story_chapters
        WHERE story_id = ?
          AND id = ?
    `, [storyId, chapterId]);

    assert.equal(rows.length, 1);

    return rows[0];
}

function continuationRequest(fixture, choiceId) {
    return {
        userId: fixture.userId,
        storyId: fixture.storyId,
        chapterId: fixture.chapterId,
        choiceId,
        idempotencyKey: crypto.randomUUID()
    };
}

function continuationSetup({
    ending = false,
    invalid = false,
    failure = null
} = {}) {
    let calls = 0;

    const service = createStoryGenerationService({
        getAIConfig: () => ({
            enabled: true
        }),

        generateAIText: async () => {
            calls++;

            if (failure) {
                throw makeError(failure);
            }

            return {
                text: invalid
                    ? "invalid JSON"
                    : JSON.stringify({
                        chapterTitle: "The Next Adventure",
                        content: "The reader follows the chosen path.",
                        contextSummary: "The adventure continues.",
                        choices: ending
                            ? []
                            : [
                                "Explore further",
                                "Read the message",
                                "Follow the light"
                            ]
                    })
            };
        }
    });

    return {
        service,
        calls: () => calls
    };
}

test("Continuation saves chapter and charges one credit", async () => {
    const fixture = await createInteractiveFixture();

    const choices = await continuationChoices(
        fixture.storyId,
        fixture.chapterId
    );

    const { service, calls } = continuationSetup();

    const result = await service.continueStory(
        continuationRequest(fixture, choices[0].id)
    );

    assert.equal(result.status, "succeeded");
    assert.equal(result.chargedCredits, 1);
    assert.equal(result.storyId, fixture.storyId);
    assert.equal(calls(), 1);

    const chapter = await continuationChapter(
        result.storyId,
        result.chapterId
    );

    assert.equal(chapter.parentId, fixture.chapterId);
    assert.equal(chapter.chapter_number, 2);
    assert.equal(Number(chapter.is_ending), 0);

    const updated = await continuationChoices(
        fixture.storyId,
        fixture.chapterId
    );

    assert.equal(updated[0].nextChapterId, result.chapterId);

    const nextChoices = await continuationChoices(
        result.storyId,
        result.chapterId
    );

    assert.equal(nextChoices.length, 3);

    await assertBalance(fixture.userId, 2, 0);
});

test("Existing chapter is reused without additional charge", async () => {
    const fixture = await createInteractiveFixture();

    const choices = await continuationChoices(
        fixture.storyId,
        fixture.chapterId
    );

    const { service, calls } = continuationSetup();

    const first = await service.continueStory(
        continuationRequest(fixture, choices[0].id)
    );

    const second = await service.continueStory(
        continuationRequest(fixture, choices[0].id)
    );

    assert.equal(second.reused, true);
    assert.equal(second.chapterId, first.chapterId);
    assert.equal(second.chargedCredits, 0);
    assert.equal(calls(), 1);

    await assertBalance(fixture.userId, 2, 0);
    assert.equal(await getRequestCount(fixture.userId), 2);
});

test("Different choices create alternate paths", async () => {
    const fixture = await createInteractiveFixture();

    const choices = await continuationChoices(
        fixture.storyId,
        fixture.chapterId
    );

    const { service, calls } = continuationSetup();

    const first = await service.continueStory(
        continuationRequest(fixture, choices[0].id)
    );

    const second = await service.continueStory(
        continuationRequest(fixture, choices[1].id)
    );

    assert.notEqual(first.chapterId, second.chapterId);
    assert.equal(first.storyId, second.storyId);
    assert.equal(calls(), 2);

    await assertBalance(fixture.userId, 3, 0);
});

test("Final chapter is saved as an ending", async () => {
    const fixture = await createInteractiveFixture();

    const choices = await continuationChoices(
        fixture.storyId,
        fixture.chapterId
    );

    const { service } = continuationSetup();

    const middle = await service.continueStory(
        continuationRequest(fixture, choices[0].id)
    );

    const middleFixture = {
        ...fixture,
        chapterId: middle.chapterId
    };

    const middleChoices = await continuationChoices(
        fixture.storyId,
        middle.chapterId
    );

    const finalService = continuationSetup({
        ending: true
    }).service;

    const ending = await finalService.continueStory(
        continuationRequest(
            middleFixture,
            middleChoices[0].id
        )
    );

    assert.equal(ending.status, "succeeded");

    const chapter = await continuationChapter(
        ending.storyId,
        ending.chapterId
    );

    assert.equal(chapter.chapter_number, 3);
    assert.equal(Number(chapter.is_ending), 1);
    assert.equal(chapter.parentId, middle.chapterId);

    const finalChoices = await continuationChoices(
        ending.storyId,
        ending.chapterId
    );

    assert.equal(finalChoices.length, 0);

    await assertBalance(fixture.userId, 3, 0);
});

test("Another user cannot continue a private story", async () => {
    const fixture = await createInteractiveFixture();
    const otherUser = await createUser();

    const choices = await continuationChoices(
        fixture.storyId,
        fixture.chapterId
    );

    const { service, calls } = continuationSetup();

    await assert.rejects(
        service.continueStory({
            ...continuationRequest(fixture, choices[0].id),
            userId: otherUser
        }),
        { code: "STORY_CHOICE_NOT_FOUND" }
    );

    assert.equal(calls(), 0);
    assert.equal(await getRequestCount(otherUser), 0);

    await assertBalance(fixture.userId, 1, 0);
});

test("Invalid continuation response refunds credit", async () => {
    const fixture = await createInteractiveFixture();

    const choices = await continuationChoices(
        fixture.storyId,
        fixture.chapterId
    );

    const { service } = continuationSetup({
        invalid: true
    });

    const result = await service.continueStory(
        continuationRequest(fixture, choices[0].id)
    );

    assert.equal(result.status, "failed");
    assert.equal(result.creditStatus, "released");
    assert.equal(result.failureCode, "INVALID_AI_RESPONSE");

    const updated = await continuationChoices(
        fixture.storyId,
        fixture.chapterId
    );

    assert.equal(updated[0].nextChapterId, null);

    await assertBalance(fixture.userId, 1, 0);
});

test("Continuation provider timeout refunds credit", async () => {
    const fixture = await createInteractiveFixture();

    const choices = await continuationChoices(
        fixture.storyId,
        fixture.chapterId
    );

    const { service } = continuationSetup({
        failure: "PROVIDER_TIMEOUT"
    });

    const result = await service.continueStory(
        continuationRequest(fixture, choices[0].id)
    );

    assert.equal(result.status, "failed");
    assert.equal(result.failureCode, "PROVIDER_TIMEOUT");
    assert.equal(result.creditStatus, "released");

    await assertBalance(fixture.userId, 1, 0);
});

test("Repeated continuation request does not charge twice", async () => {
    const fixture = await createInteractiveFixture();

    const choices = await continuationChoices(
        fixture.storyId,
        fixture.chapterId
    );

    const { service, calls } = continuationSetup();

    const req = continuationRequest(
        fixture,
        choices[0].id
    );

    const first = await service.continueStory(req);
    const second = await service.continueStory(req);

    assert.equal(first.chapterId, second.chapterId);
    assert.equal(second.duplicate, true);
    assert.equal(calls(), 1);

    await assertBalance(fixture.userId, 2, 0);
});


async function expireTestReservation(userId, requestId) {
    const [updated] = await pool.execute(`
        UPDATE ai_generation_requests
        SET reservation_expires_at =
            DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 SECOND),
            reserved_at =
            DATE_SUB(UTC_TIMESTAMP(), INTERVAL 10 MINUTE)
        WHERE id = ?
          AND user_id = ?
          AND status IN ('reserved', 'processing')
    `, [requestId, userId]);

    assert.equal(updated.affectedRows, 1);
}

test("Expired reservation permits a new generation", async () => {
    const userId = await createUser();

    const oldRequest = request(userId);
    const old = await reserveCredits(oldRequest);

    await assertBalance(userId, 0, 1);

    await expireTestReservation(
        userId,
        old.requestId
    );

    const fresh = await reserveCredits(
        request(userId)
    );

    assert.equal(fresh.created, true);

    const expired = await getGenerationRequest(
        userId,
        oldRequest.idempotencyKey
    );

    assert.equal(expired.status, "failed");
    assert.equal(expired.credit_status, "released");
    assert.equal(
        expired.failure_code,
        "RESERVATION_EXPIRED"
    );

    await assertBalance(userId, 0, 1);

    await releaseCredits({
        userId,
        requestId: fresh.requestId,
        failureCode: "GENERATION_CANCELLED"
    });

    await assertBalance(userId, 0, 0);
});

test("Expired duplicate request returns released state", async () => {
    const userId = await createUser();

    const req = request(userId);
    const first = await reserveCredits(req);

    await expireTestReservation(
        userId,
        first.requestId
    );

    const duplicate = await reserveCredits(req);

    assert.equal(duplicate.created, false);
    assert.equal(duplicate.status, "failed");
    assert.equal(duplicate.creditStatus, "released");
    assert.equal(
        duplicate.failureCode,
        "RESERVATION_EXPIRED"
    );

    await assertBalance(userId, 0, 0);
});

test("Expired processing request cannot charge credits", async () => {
    const userId = await createUser();

    const old = await reserveCredits(
        request(userId)
    );

    await startProcessing({
        userId,
        requestId: old.requestId
    });

    await expireTestReservation(
        userId,
        old.requestId
    );

    const fresh = await reserveCredits(
        request(userId)
    );

    await assert.rejects(
        completeGeneration({
            userId,
            requestId: old.requestId,
            story: sampleResponse({
                storyType: "normal",
                length: "short",
                language: "en"
            })
        }),
        { code: "INVALID_REQUEST_STATE" }
    );

    assert.equal(await countStories(userId), 0);

    await assertBalance(userId, 0, 1);

    await releaseCredits({
        userId,
        requestId: fresh.requestId,
        failureCode: "GENERATION_CANCELLED"
    });

    await assertBalance(userId, 0, 0);
});

test("Concurrent recovery cannot refund twice", async () => {
    const userId = await createUser();

    const old = await reserveCredits(
        request(userId)
    );

    await expireTestReservation(
        userId,
        old.requestId
    );

    const results = await Promise.allSettled([
        reserveCredits(request(userId)),
        reserveCredits(request(userId))
    ]);

    const successful = results.filter(
        result => result.status === "fulfilled"
    );

    const rejected = results.filter(
        result => result.status === "rejected"
    );

    assert.equal(successful.length, 1);
    assert.equal(rejected.length, 1);

    assert.equal(
        rejected[0].reason.code,
        "AI_GENERATION_IN_PROGRESS"
    );

    await assertBalance(userId, 0, 1);

    await releaseCredits({
        userId,
        requestId: successful[0].value.requestId,
        failureCode: "GENERATION_CANCELLED"
    });

    await assertBalance(userId, 0, 0);
});


test("Reused chapter rejects conflicting idempotency key", async () => {
    const fixture = await createInteractiveFixture();

    const choices = await continuationChoices(
        fixture.storyId,
        fixture.chapterId
    );

    const { service, calls } = continuationSetup();

    const first = continuationRequest(
        fixture, choices[0].id
    );

    const second = continuationRequest(
        fixture, choices[1].id
    );

    await service.continueStory(first);
    await service.continueStory(second);

    await assert.rejects(
        service.continueStory({
            ...first,
            idempotencyKey: second.idempotencyKey
        }),
        { code: "AI_IDEMPOTENCY_CONFLICT" }
    );

    assert.equal(calls(), 2);

    await assertBalance(fixture.userId, 3, 0);
});

test("Concurrent identical continuation charges only once", async () => {
    const fixture = await createInteractiveFixture();

    const choices = await continuationChoices(
        fixture.storyId,
        fixture.chapterId
    );

    const { service, calls } = continuationSetup();

    const req = continuationRequest(
        fixture, choices[0].id
    );

    const results = await Promise.all([
        service.continueStory(req),
        service.continueStory(req)
    ]);

    assert.equal(calls(), 1);

    const completed = results.find(
        result => result.status === "succeeded"
    );

    assert.ok(completed);

    const updated = await continuationChoices(
        fixture.storyId,
        fixture.chapterId
    );

    assert.equal(
        updated[0].nextChapterId,
        completed.chapterId
    );

    await assertBalance(fixture.userId, 2, 0);
    assert.equal(await getRequestCount(fixture.userId), 2);
});


const apiApp = require("../server");

const {
    createSession: createApiTestSession
} = require("../models/sessionModel");

const {
    generateToken: generateApiTestToken
} = require("../utils/tokenUtils");

const {
    COOKIE_NAME: API_TEST_COOKIE
} = require("../utils/cookieUtils");

let apiTestServer;
let apiTestBase;

async function startApiTestServer() {
    if (apiTestServer) {
        return;
    }

    assert.equal(safeConnection, true);

    await new Promise((resolve, reject) => {
        apiTestServer = apiApp.listen(
            0,
            "127.0.0.1",
            resolve
        );

        apiTestServer.once("error", reject);
    });

    apiTestBase =
        "http://127.0.0.1:" +
        apiTestServer.address().port;
}

async function createApiCookie(userId) {
    const fixture = fixtures.find(
        item => item.userId === userId
    );

    assert.ok(fixture);

    const sessionId = await createApiTestSession(
        userId,
        "unused-test-password-hash",
        "Prologue API Integration Test",
        fixture.email
    );

    assert.ok(sessionId);

    return API_TEST_COOKIE + "=" +
        generateApiTestToken(userId, sessionId);
}

async function aiApiRequest(path, {
    cookie,
    method = "GET",
    body,
    origin = process.env.FRONTEND_URL
} = {}) {
    await startApiTestServer();

    const headers = {};

    if (cookie) {
        headers.Cookie = cookie;
    }

    if (origin) {
        headers.Origin = origin;
    }

    if (body !== undefined) {
        headers["Content-Type"] = "application/json";
    }

    const response = await fetch(
        apiTestBase + "/api/ai" + path,
        {
            method,
            headers,
            body: body === undefined
                ? undefined
                : JSON.stringify(body)
        }
    );

    return {
        status: response.status,
        headers: response.headers,
        body: await response.json()
    };
}

test("AI API rejects unauthenticated requests", async () => {
    const result = await aiApiRequest("/credits");

    assert.equal(result.status, 401);
});

test("AI API returns initial daily credit balance", async () => {
    const userId = await createUser();
    const cookie = await createApiCookie(userId);

    const result = await aiApiRequest(
        "/credits", { cookie }
    );

    assert.equal(result.status, 200);
    assert.equal(result.body.creditLimit, 10);
    assert.equal(result.body.usedCredits, 0);
    assert.equal(result.body.reservedCredits, 0);
    assert.equal(result.body.availableCredits, 10);
    assert.equal(
        result.headers.get("cache-control"),
        "no-store"
    );
});

test("AI API previews valid story preferences", async () => {
    const userId = await createUser();
    const cookie = await createApiCookie(userId);

    const result = await aiApiRequest(
        "/stories/preview",
        {
            cookie,
            method: "POST",
            body: generationRequest(userId).input
        }
    );

    assert.equal(result.status, 200);
    assert.equal(result.body.creditCost, 1);
    assert.equal(
        result.body.preferences.storyType,
        "normal"
    );

    assert.equal(await getRequestCount(userId), 0);
});

test("AI API rejects invalid preview preferences", async () => {
    const userId = await createUser();
    const cookie = await createApiCookie(userId);

    const result = await aiApiRequest(
        "/stories/preview",
        {
            cookie,
            method: "POST",
            body: {
                ...generationRequest(userId).input,
                genre: "invalid-genre"
            }
        }
    );

    assert.equal(result.status, 400);
});

test("AI API rejects untrusted request origin", async () => {
    const userId = await createUser();
    const cookie = await createApiCookie(userId);

    const result = await aiApiRequest(
        "/stories/preview",
        {
            cookie,
            method: "POST",
            origin: "https://untrusted.example.invalid",
            body: generationRequest(userId).input
        }
    );

    assert.equal(result.status, 403);
});

test("AI API respects disabled generation setting", async () => {
    const userId = await createUser();
    const cookie = await createApiCookie(userId);
    const req = generationRequest(userId);

    const result = await aiApiRequest(
        "/stories/generate",
        {
            cookie,
            method: "POST",
            body: {
                input: req.input,
                idempotencyKey: req.idempotencyKey
            }
        }
    );

    assert.equal(result.status, 503);
    assert.equal(
        result.body.code,
        "AI_GENERATION_DISABLED"
    );

    assert.equal(await getRequestCount(userId), 0);
});

test("AI API rejects injected user identity", async () => {
    const userId = await createUser();
    const cookie = await createApiCookie(userId);
    const req = generationRequest(userId);

    const result = await aiApiRequest(
        "/stories/generate",
        {
            cookie,
            method: "POST",
            body: {
                userId: "999",
                input: req.input,
                idempotencyKey: req.idempotencyKey
            }
        }
    );

    assert.equal(result.status, 400);
    assert.equal(await getRequestCount(userId), 0);
});

test("AI API lists saved personal stories", async () => {
    const fixture = await createInteractiveFixture();
    const cookie = await createApiCookie(fixture.userId);

    const result = await aiApiRequest(
        "/stories", { cookie }
    );

    assert.equal(result.status, 200);
    assert.equal(result.body.page, 1);
    assert.equal(result.body.stories.length, 1);
    assert.equal(
        result.body.stories[0].storyId,
        fixture.storyId
    );
});

test("AI API rejects invalid pagination", async () => {
    const userId = await createUser();
    const cookie = await createApiCookie(userId);

    const result = await aiApiRequest(
        "/stories?page=-1", { cookie }
    );

    assert.equal(result.status, 400);
});

test("AI API retrieves owned story details", async () => {
    const fixture = await createInteractiveFixture();
    const cookie = await createApiCookie(fixture.userId);

    const result = await aiApiRequest(
        "/stories/" + fixture.storyId,
        { cookie }
    );

    assert.equal(result.status, 200);
    assert.equal(result.body.storyId, fixture.storyId);
    assert.equal(result.body.rootChapterId, fixture.chapterId);
    assert.equal(result.body.storyType, "interactive");
    assert.equal(result.body.maxChapters, 3);
});

test("AI API retrieves chapter and choices", async () => {
    const fixture = await createInteractiveFixture();
    const cookie = await createApiCookie(fixture.userId);

    const result = await aiApiRequest(
        "/stories/" + fixture.storyId +
        "/chapters/" + fixture.chapterId,
        { cookie }
    );

    assert.equal(result.status, 200);
    assert.equal(result.body.chapterId, fixture.chapterId);
    assert.equal(result.body.isEnding, false);
    assert.equal(result.body.choices.length, 3);
});

test("AI API protects another user's private stories", async () => {
    const fixture = await createInteractiveFixture();
    const otherUser = await createUser();
    const cookie = await createApiCookie(otherUser);

    const story = await aiApiRequest(
        "/stories/" + fixture.storyId,
        { cookie }
    );

    const chapter = await aiApiRequest(
        "/stories/" + fixture.storyId +
        "/chapters/" + fixture.chapterId,
        { cookie }
    );

    const list = await aiApiRequest(
        "/stories", { cookie }
    );

    assert.equal(story.status, 404);
    assert.equal(chapter.status, 404);
    assert.equal(list.status, 200);
    assert.equal(list.body.stories.length, 0);
});

test("AI API returns actual charged credit balance", async () => {
    const fixture = await createInteractiveFixture();
    const cookie = await createApiCookie(fixture.userId);

    const result = await aiApiRequest(
        "/credits", { cookie }
    );

    assert.equal(result.status, 200);
    assert.equal(result.body.usedCredits, 1);
    assert.equal(result.body.reservedCredits, 0);
    assert.equal(result.body.availableCredits, 9);
});

test("AI API protects generation request status", async () => {
    const userId = await createUser();
    const cookie = await createApiCookie(userId);

    const req = generationRequest(userId);
    const { service } = setup(req.input);
    const generated = await service.generateStory(req);

    const owned = await aiApiRequest(
        "/requests/" + generated.requestId,
        { cookie }
    );

    assert.equal(owned.status, 200);
    assert.equal(owned.body.status, "succeeded");
    assert.equal(owned.body.creditStatus, "charged");
    assert.equal(owned.body.storyId, generated.storyId);

    const otherUser = await createUser();
    const otherCookie = await createApiCookie(otherUser);

    const denied = await aiApiRequest(
        "/requests/" + generated.requestId,
        { cookie: otherCookie }
    );

    assert.equal(denied.status, 404);
});

test("AI API reuses saved continuation while AI is disabled", async () => {
    const fixture = await createInteractiveFixture();

    const choices = await continuationChoices(
        fixture.storyId,
        fixture.chapterId
    );

    const { service } = continuationSetup();

    const generated = await service.continueStory(
        continuationRequest(fixture, choices[0].id)
    );

    const cookie = await createApiCookie(fixture.userId);

    const req = continuationRequest(
        fixture, choices[0].id
    );

    const result = await aiApiRequest(
        "/stories/continue",
        {
            cookie,
            method: "POST",
            body: {
                storyId: req.storyId,
                chapterId: req.chapterId,
                choiceId: req.choiceId,
                idempotencyKey: req.idempotencyKey
            }
        }
    );

    assert.equal(result.status, 200);
    assert.equal(result.body.reused, true);
    assert.equal(result.body.chargedCredits, 0);
    assert.equal(
        result.body.chapterId,
        generated.chapterId
    );

    await assertBalance(fixture.userId, 2, 0);
});

test.after(async () => {
    if (apiTestServer) {
        await new Promise((resolve, reject) => {
            apiTestServer.close(error => {
                if (error) reject(error);
                else resolve();
            });

            apiTestServer.closeAllConnections();
        });
    }
});



test("Reading library integration: complete reading workflow", async () => {
    const { userId, storyId, chapterId } =
        await createInteractiveFixture();

    const {
        startReading,
        saveReading
    } = require("../models/storyReadingModel");

    const {
        listReadingStories,
        listReadingHistory,
        getResumePosition
    } = require("../models/storyReadingQueryModel");

    const started = await startReading({
        userId, storyId, chapterId
    });

    assert.equal(started.readingPosition, 0);
    assert.equal(started.resumed, false);

    const repeated = await startReading({
        userId, storyId, chapterId
    });

    assert.equal(repeated.sessionId, started.sessionId);
    assert.equal(repeated.resumed, true);

    const updated = await saveReading({
        userId,
        sessionId: started.sessionId,
        position: 45.25
    });

    assert.equal(updated.readingPosition, 45.25);
    assert.equal(updated.chapterCompleted, false);

    const resume = await getResumePosition(
        userId, storyId
    );

    assert.equal(resume.chapterId, chapterId);
    assert.equal(resume.readingPosition, 45.25);

    const current = await listReadingStories(
        userId, false
    );

    assert.equal(current.stories.length, 1);
    assert.equal(current.stories[0].storyId, storyId);

    const finished = await saveReading({
        userId,
        sessionId: started.sessionId,
        position: 100,
        finish: true
    });

    assert.equal(finished.chapterCompleted, true);
    assert.equal(finished.sessionClosed, true);
    assert.equal(finished.endingCompleted, false);

    const history = await listReadingHistory(userId);

    assert.equal(history.history.length, 1);
    assert.equal(history.history[0].startPosition, 0);
    assert.equal(history.history[0].endPosition, 100);
    assert.equal(history.history[0].sessionClosed, true);

    await assert.rejects(
        saveReading({
            userId,
            sessionId: started.sessionId,
            position: 50
        }),
        { code: "READING_SESSION_CLOSED" }
    );

    const revisited = await startReading({
        userId, storyId, chapterId
    });

    assert.notEqual(
        revisited.sessionId, started.sessionId
    );

    assert.equal(revisited.readingPosition, 100);

    const reread = await saveReading({
        userId,
        sessionId: revisited.sessionId,
        position: 20,
        finish: true
    });

    assert.equal(reread.readingPosition, 100);
    assert.equal(reread.chapterCompleted, true);

    await assertBalance(userId, 1, 0);
});

test("Reading library integration: completed normal story", async () => {
    const userId = await createUser();
    const request = generationRequest(userId);
    const { service } = setup(request.input);

    const generated = await service.generateStory(request);

    assert.equal(generated.status, "succeeded");

    const { storyId, chapterId } = generated;

    const {
        startReading,
        saveReading
    } = require("../models/storyReadingModel");

    const {
        listReadingStories
    } = require("../models/storyReadingQueryModel");

    const started = await startReading({
        userId, storyId, chapterId
    });

    const result = await saveReading({
        userId,
        sessionId: started.sessionId,
        position: 100,
        finish: true
    });

    assert.equal(result.endingCompleted, true);

    const completed = await listReadingStories(
        userId, true
    );

    assert.equal(completed.stories.length, 1);
    assert.equal(completed.stories[0].storyId, storyId);
    assert.equal(completed.stories[0].storyCompleted, true);
    assert.ok(completed.stories[0].completedAt);

    const current = await listReadingStories(
        userId, false
    );

    assert.equal(current.stories.length, 0);

    await assertBalance(userId, 1, 0);
});

test("Reading library integration: private story protection", async () => {
    const { userId, storyId, chapterId } =
        await createInteractiveFixture();

    const otherUser = await createUser();

    const {
        startReading,
        saveReading
    } = require("../models/storyReadingModel");

    const {
        getResumePosition,
        listReadingHistory,
        listReadingStories
    } = require("../models/storyReadingQueryModel");

    const started = await startReading({
        userId, storyId, chapterId
    });

    await assert.rejects(
        startReading({
            userId: otherUser,
            storyId,
            chapterId
        }),
        { code: "READING_CHAPTER_NOT_FOUND" }
    );

    await assert.rejects(
        saveReading({
            userId: otherUser,
            sessionId: started.sessionId,
            position: 100
        }),
        { code: "READING_SESSION_NOT_FOUND" }
    );

    assert.equal(
        await getResumePosition(otherUser, storyId),
        null
    );

    const history = await listReadingHistory(otherUser);
    assert.equal(history.history.length, 0);

    const current = await listReadingStories(
        otherUser, false
    );

    assert.equal(current.stories.length, 0);
});

test("Reading library integration: invalid progress rejected", async () => {
    const { userId, storyId, chapterId } =
        await createInteractiveFixture();

    const {
        startReading,
        saveReading
    } = require("../models/storyReadingModel");

    const started = await startReading({
        userId, storyId, chapterId
    });

    for (const position of [-1, 101, "50", 12.345]) {
        await assert.rejects(
            saveReading({
                userId,
                sessionId: started.sessionId,
                position
            }),
            { code: "INVALID_READING_INPUT" }
        );
    }
});


test("Reading HTTP integration: authentication required", async () => {
    const response = await aiApiRequest(
        "/reading/current"
    );

    assert.equal(response.status, 401);
});

test("Reading HTTP integration: complete API workflow", async () => {
    const { userId, storyId, chapterId } =
        await createInteractiveFixture();

    const cookie = await createApiCookie(userId);

    const started = await aiApiRequest(
        "/reading/start",
        {
            cookie,
            method: "POST",
            body: { storyId, chapterId }
        }
    );

    assert.equal(started.status, 201);

    const sessionId = started.body.sessionId;

    assert.ok(sessionId);

    const progress = await aiApiRequest(
        "/reading/progress",
        {
            cookie,
            method: "PUT",
            body: {
                sessionId,
                position: 65.5
            }
        }
    );

    assert.equal(progress.status, 200);
    assert.equal(progress.body.readingPosition, 65.5);

    const resume = await aiApiRequest(
        "/reading/resume/" + storyId,
        { cookie }
    );

    assert.equal(resume.status, 200);
    assert.equal(resume.body.readingPosition, 65.5);

    const current = await aiApiRequest(
        "/reading/current",
        { cookie }
    );

    assert.equal(current.status, 200);
    assert.equal(current.body.stories.length, 1);

    const finished = await aiApiRequest(
        "/reading/finish",
        {
            cookie,
            method: "POST",
            body: {
                sessionId,
                position: 100
            }
        }
    );

    assert.equal(finished.status, 200);
    assert.equal(finished.body.chapterCompleted, true);
    assert.equal(finished.body.sessionClosed, true);

    const history = await aiApiRequest(
        "/reading/history",
        { cookie }
    );

    assert.equal(history.status, 200);
    assert.equal(history.body.history.length, 1);
    assert.equal(history.body.history[0].endPosition, 100);

    const completed = await aiApiRequest(
        "/reading/completed",
        { cookie }
    );

    assert.equal(completed.status, 200);
    assert.equal(completed.body.stories.length, 0);

    await assertBalance(userId, 1, 0);
});

test("Reading HTTP integration: rejects injected identity", async () => {
    const { userId, storyId, chapterId } =
        await createInteractiveFixture();

    const cookie = await createApiCookie(userId);

    const response = await aiApiRequest(
        "/reading/start",
        {
            cookie,
            method: "POST",
            body: {
                storyId,
                chapterId,
                userId: "1"
            }
        }
    );

    assert.equal(response.status, 400);
});

test("Reading HTTP integration: rejects untrusted origin", async () => {
    const { userId, storyId, chapterId } =
        await createInteractiveFixture();

    const cookie = await createApiCookie(userId);

    const response = await aiApiRequest(
        "/reading/start",
        {
            cookie,
            method: "POST",
            origin: "https://untrusted.example",
            body: { storyId, chapterId }
        }
    );

    assert.equal(response.status, 403);
});

test("Reading HTTP integration: prevents cross-user access", async () => {
    const { userId, storyId, chapterId } =
        await createInteractiveFixture();

    const otherUser = await createUser();

    const ownerCookie = await createApiCookie(userId);
    const otherCookie = await createApiCookie(otherUser);

    const started = await aiApiRequest(
        "/reading/start",
        {
            cookie: ownerCookie,
            method: "POST",
            body: { storyId, chapterId }
        }
    );

    assert.equal(started.status, 201);

    const response = await aiApiRequest(
        "/reading/progress",
        {
            cookie: otherCookie,
            method: "PUT",
            body: {
                sessionId: started.body.sessionId,
                position: 100
            }
        }
    );

    assert.equal(response.status, 404);

    const resume = await aiApiRequest(
        "/reading/resume/" + storyId,
        { cookie: otherCookie }
    );

    assert.equal(resume.status, 404);
});

test("Reading HTTP integration: rejects invalid pagination", async () => {
    const userId = await createUser();
    const cookie = await createApiCookie(userId);

    const response = await aiApiRequest(
        "/reading/history?page=0",
        { cookie }
    );

    assert.equal(response.status, 400);
});


test("Reading library integration: resume follows reopened chapter", async () => {
    const { userId, storyId, chapterId } =
        await createInteractiveFixture();

    const {
        startReading,
        saveReading
    } = require("../models/storyReadingModel");

    const {
        getResumePosition
    } = require("../models/storyReadingQueryModel");

    const choices = await continuationChoices(
        storyId, chapterId
    );

    const { service } = continuationSetup();

    const generated = await service.continueStory(
        continuationRequest(
            { userId, storyId, chapterId },
            choices[0].id
        )
    );

    assert.equal(generated.status, "succeeded");

    const nextChapterId = generated.chapterId;

    const first = await startReading({
        userId, storyId, chapterId
    });

    await saveReading({
        userId,
        sessionId: first.sessionId,
        position: 35
    });

    await startReading({
        userId,
        storyId,
        chapterId: nextChapterId
    });

    let resume = await getResumePosition(
        userId, storyId
    );

    assert.equal(resume.chapterId, nextChapterId);

    const reopened = await startReading({
        userId, storyId, chapterId
    });

    assert.equal(reopened.sessionId, first.sessionId);
    assert.equal(reopened.resumed, true);
    assert.equal(reopened.readingPosition, 35);

    resume = await getResumePosition(
        userId, storyId
    );

    assert.equal(resume.chapterId, chapterId);
    assert.equal(resume.readingPosition, 35);

    await assertBalance(userId, 2, 0);
});


const libraryBookmarks = require(
    "../models/storyBookmarkModel"
);

const libraryCollections = require(
    "../models/storyCollectionModel"
);

const libraryQueries = require(
    "../models/storyCollectionQueryModel"
);

test("Library integration: bookmark lifecycle", async () => {
    const { userId, storyId } =
        await createInteractiveFixture();

    const first = await libraryBookmarks.addBookmark(
        userId, storyId
    );

    assert.equal(first.created, true);
    assert.equal(first.saved, true);

    const duplicate = await libraryBookmarks.addBookmark(
        userId, storyId
    );

    assert.equal(duplicate.created, false);
    assert.equal(
        duplicate.bookmarkId,
        first.bookmarkId
    );

    const list = await libraryBookmarks.listBookmarks(
        userId
    );

    assert.equal(list.stories.length, 1);
    assert.equal(list.stories[0].storyId, storyId);

    const removed = await libraryBookmarks.removeBookmark(
        userId, storyId
    );

    assert.equal(removed.removed, true);

    const empty = await libraryBookmarks.listBookmarks(
        userId
    );

    assert.equal(empty.stories.length, 0);

    await assertBalance(userId, 1, 0);
});

test("Library integration: rejects foreign private story", async () => {
    const { storyId } = await createInteractiveFixture();
    const otherUser = await createUser();

    await assert.rejects(
        libraryBookmarks.addBookmark(otherUser, storyId),
        { code: "LIBRARY_STORY_NOT_FOUND" }
    );
});

test("Library integration: collection lifecycle", async () => {
    const { userId, storyId } =
        await createInteractiveFixture();

    const collection = await libraryCollections.createCollection(
        userId,
        {
            name: "Fantasy",
            description: "Favourite stories"
        }
    );

    const collectionId = collection.collectionId;

    const added = await libraryCollections.addStory(
        userId, collectionId, storyId
    );

    assert.equal(added.created, true);

    const duplicate = await libraryCollections.addStory(
        userId, collectionId, storyId
    );

    assert.equal(duplicate.created, false);

    const list = await libraryQueries.listCollections(
        userId
    );

    assert.equal(list.collections.length, 1);
    assert.equal(list.collections[0].storyCount, 1);

    const details = await libraryQueries.getCollection(
        userId, collectionId
    );

    assert.equal(details.stories.length, 1);
    assert.equal(details.stories[0].storyId, storyId);

    const updated = await libraryCollections.updateCollection(
        userId,
        collectionId,
        { name: "Adventure" }
    );

    assert.equal(updated.name, "Adventure");
    assert.equal(updated.description, null);

    const removed = await libraryCollections.removeStory(
        userId, collectionId, storyId
    );

    assert.equal(removed.removed, true);

    const empty = await libraryQueries.getCollection(
        userId, collectionId
    );

    assert.equal(empty.stories.length, 0);

    await libraryCollections.deleteCollection(
        userId, collectionId
    );

    await assert.rejects(
        libraryQueries.getCollection(userId, collectionId),
        { code: "COLLECTION_NOT_FOUND" }
    );

    assert.equal(await countStories(userId), 1);
    await assertBalance(userId, 1, 0);
});

test("Library integration: duplicate collection names", async () => {
    const userId = await createUser();

    await libraryCollections.createCollection(
        userId, { name: "Fantasy" }
    );

    await assert.rejects(
        libraryCollections.createCollection(
            userId, { name: "Fantasy" }
        ),
        { code: "COLLECTION_NAME_EXISTS" }
    );
});

test("Library integration: collection ownership protection", async () => {
    const { userId, storyId } =
        await createInteractiveFixture();

    const otherUser = await createUser();

    const { collectionId } =
        await libraryCollections.createCollection(
            userId, { name: "Private collection" }
        );

    const expected = {
        code: "COLLECTION_NOT_FOUND"
    };

    await assert.rejects(
        libraryQueries.getCollection(
            otherUser, collectionId
        ),
        expected
    );

    await assert.rejects(
        libraryCollections.updateCollection(
            otherUser,
            collectionId,
            { name: "Unauthorized change" }
        ),
        expected
    );

    await assert.rejects(
        libraryCollections.deleteCollection(
            otherUser, collectionId
        ),
        expected
    );

    await assert.rejects(
        libraryCollections.addStory(
            otherUser, collectionId, storyId
        ),
        expected
    );

    await assert.rejects(
        libraryCollections.removeStory(
            otherUser, collectionId, storyId
        ),
        expected
    );
});

test("Library integration: rejects foreign story in collection", async () => {
    const { storyId } = await createInteractiveFixture();
    const userId = await createUser();

    const { collectionId } =
        await libraryCollections.createCollection(
            userId, { name: "My collection" }
        );

    await assert.rejects(
        libraryCollections.addStory(
            userId, collectionId, storyId
        ),
        { code: "LIBRARY_STORY_NOT_FOUND" }
    );
});

test("Library integration: collection deletion preserves stories", async () => {
    const { userId, storyId } =
        await createInteractiveFixture();

    await libraryBookmarks.addBookmark(
        userId, storyId
    );

    const { collectionId } =
        await libraryCollections.createCollection(
            userId, { name: "Temporary collection" }
        );

    await libraryCollections.addStory(
        userId, collectionId, storyId
    );

    await libraryCollections.deleteCollection(
        userId, collectionId
    );

    const [rows] = await pool.execute(`
        SELECT COUNT(*) AS total
        FROM story_collection_items
        WHERE collection_id = ?
    `, [collectionId]);

    assert.equal(Number(rows[0].total), 0);
    assert.equal(await countStories(userId), 1);

    const bookmarks = await libraryBookmarks.listBookmarks(
        userId
    );

    assert.equal(bookmarks.stories.length, 1);
});


test("Library HTTP integration: requires authentication", async () => {
    const result = await aiApiRequest(
        "/library/bookmarks"
    );

    assert.equal(result.status, 401);
});

test("Library HTTP integration: bookmark lifecycle", async () => {
    const { userId, storyId } =
        await createInteractiveFixture();

    const cookie = await createApiCookie(userId);

    const saved = await aiApiRequest(
        "/library/bookmarks",
        {
            cookie,
            method: "POST",
            body: { storyId }
        }
    );

    assert.equal(saved.status, 201);

    const duplicate = await aiApiRequest(
        "/library/bookmarks",
        {
            cookie,
            method: "POST",
            body: { storyId }
        }
    );

    assert.equal(duplicate.status, 200);

    const list = await aiApiRequest(
        "/library/bookmarks", { cookie }
    );

    assert.equal(list.status, 200);
    assert.equal(list.body.stories.length, 1);

    const removed = await aiApiRequest(
        "/library/bookmarks/" + storyId,
        { cookie, method: "DELETE" }
    );

    assert.equal(removed.status, 200);
    assert.equal(removed.body.removed, true);
});

test("Library HTTP integration: collection lifecycle", async () => {
    const { userId, storyId } =
        await createInteractiveFixture();

    const cookie = await createApiCookie(userId);

    const created = await aiApiRequest(
        "/library/collections",
        {
            cookie,
            method: "POST",
            body: { name: "Fantasy" }
        }
    );

    assert.equal(created.status, 201);

    const path = "/library/collections/" +
        created.body.collectionId;

    const added = await aiApiRequest(
        path + "/stories",
        {
            cookie,
            method: "POST",
            body: { storyId }
        }
    );

    assert.equal(added.status, 201);

    const details = await aiApiRequest(
        path, { cookie }
    );

    assert.equal(details.status, 200);
    assert.equal(details.body.stories.length, 1);

    const updated = await aiApiRequest(
        path,
        {
            cookie,
            method: "PUT",
            body: { name: "Adventure" }
        }
    );

    assert.equal(updated.status, 200);

    const list = await aiApiRequest(
        "/library/collections", { cookie }
    );

    assert.equal(list.status, 200);
    assert.equal(list.body.collections[0].name, "Adventure");

    const removed = await aiApiRequest(
        path + "/stories/" + storyId,
        { cookie, method: "DELETE" }
    );

    assert.equal(removed.status, 200);

    const deleted = await aiApiRequest(
        path,
        { cookie, method: "DELETE" }
    );

    assert.equal(deleted.status, 200);
});

test("Library HTTP integration: rejects injected user ID", async () => {
    const userId = await createUser();
    const cookie = await createApiCookie(userId);

    const result = await aiApiRequest(
        "/library/collections",
        {
            cookie,
            method: "POST",
            body: {
                name: "Invalid",
                userId: "1"
            }
        }
    );

    assert.equal(result.status, 400);
});

test("Library HTTP integration: rejects untrusted origin", async () => {
    const userId = await createUser();
    const cookie = await createApiCookie(userId);

    const result = await aiApiRequest(
        "/library/collections",
        {
            cookie,
            method: "POST",
            origin: "https://untrusted.example",
            body: { name: "Invalid" }
        }
    );

    assert.equal(result.status, 403);
});

test("Library HTTP integration: rejects foreign collection", async () => {
    const owner = await createUser();
    const otherUser = await createUser();

    const { collectionId } =
        await libraryCollections.createCollection(
            owner, { name: "Private" }
        );

    const cookie = await createApiCookie(otherUser);

    const result = await aiApiRequest(
        "/library/collections/" + collectionId,
        { cookie }
    );

    assert.equal(result.status, 404);
});

test("Library HTTP integration: rejects invalid pagination", async () => {
    const userId = await createUser();
    const cookie = await createApiCookie(userId);

    const result = await aiApiRequest(
        "/library/bookmarks?page=0",
        { cookie }
    );

    assert.equal(result.status, 400);
});


const reviewModel = require(
    "../models/storyReviewModel"
);

const reviewQueries = require(
    "../models/storyReviewQueryModel"
);

const reviewReadingModel = require(
    "../models/storyReadingModel"
);

async function createCompletedReviewFixture() {
    const userId = await createUser();

    const input = generationRequest(userId);

    const { service } = setup(input.input);

    const generated = await service.generateStory(input);

    assert.equal(generated.status, "succeeded");

    const storyId = generated.storyId;
    const chapterId = generated.chapterId;

    const session = await reviewReadingModel.startReading({
        userId,
        storyId,
        chapterId
    });

    const completed = await reviewReadingModel.saveReading({
        userId,
        sessionId: session.sessionId,
        position: 100,
        finish: true
    });

    assert.equal(completed.endingCompleted, true);

    return { userId, storyId, chapterId };
}

test("Review integration: rejects incomplete story", async () => {
    const { userId, storyId } =
        await createInteractiveFixture();

    await assert.rejects(
        reviewModel.saveReview(userId, storyId, {
            rating: 5
        }),
        { code: "STORY_NOT_COMPLETED" }
    );
});

test("Review integration: empty rating summary", async () => {
    const { userId, storyId } =
        await createCompletedReviewFixture();

    const summary = await reviewQueries.getRatingSummary(
        userId, storyId
    );

    assert.equal(summary.averageRating, null);
    assert.equal(summary.ratingCount, 0);
    assert.equal(summary.reviewCount, 0);
});

test("Review integration: create update and delete", async () => {
    const { userId, storyId } =
        await createCompletedReviewFixture();

    const created = await reviewModel.saveReview(
        userId, storyId, {
            rating: 5,
            reviewText: "Excellent story"
        }
    );

    assert.equal(created.created, true);

    const updated = await reviewModel.saveReview(
        userId, storyId, {
            rating: 4,
            reviewText: "Updated review"
        }
    );

    assert.equal(updated.created, false);
    assert.equal(updated.reviewId, created.reviewId);

    const mine = await reviewQueries.getMyReview(
        userId, storyId
    );

    assert.equal(mine.rating, 4);
    assert.equal(mine.reviewText, "Updated review");

    const summary = await reviewQueries.getRatingSummary(
        userId, storyId
    );

    assert.equal(summary.averageRating, 4);
    assert.equal(summary.ratingCount, 1);
    assert.equal(summary.reviewCount, 1);
    assert.equal(summary.distribution[4], 1);

    await reviewModel.deleteReview(userId, storyId);

    assert.equal(
        await reviewQueries.getMyReview(userId, storyId),
        null
    );

    const empty = await reviewQueries.getRatingSummary(
        userId, storyId
    );

    assert.equal(empty.ratingCount, 0);

    await assertBalance(userId, 1, 0);
});

test("Review integration: rating without written review", async () => {
    const { userId, storyId } =
        await createCompletedReviewFixture();

    await reviewModel.saveReview(
        userId, storyId, { rating: 3 }
    );

    const summary = await reviewQueries.getRatingSummary(
        userId, storyId
    );

    assert.equal(summary.averageRating, 3);
    assert.equal(summary.ratingCount, 1);
    assert.equal(summary.reviewCount, 0);
});

test("Review integration: spoiler protection", async () => {
    const { userId, storyId } =
        await createCompletedReviewFixture();

    await reviewModel.saveReview(userId, storyId, {
        rating: 5,
        reviewText: "Secret ending",
        containsSpoilers: true
    });

    const hidden = await reviewQueries.listReviews(
        userId, storyId
    );

    assert.equal(hidden.reviews[0].reviewText, null);
    assert.equal(hidden.reviews[0].spoilerHidden, true);

    const visible = await reviewQueries.listReviews(
        userId, storyId, { spoilers: "include" }
    );

    assert.equal(
        visible.reviews[0].reviewText,
        "Secret ending"
    );

    assert.equal(visible.reviews[0].spoilerHidden, false);
});

test("Review integration: rating filters and history", async () => {
    const { userId, storyId } =
        await createCompletedReviewFixture();

    await reviewModel.saveReview(
        userId, storyId, { rating: 5 }
    );

    const matching = await reviewQueries.listReviews(
        userId, storyId, {
            rating: "5",
            sort: "highest"
        }
    );

    assert.equal(matching.reviews.length, 1);

    const nonmatching = await reviewQueries.listReviews(
        userId, storyId, { rating: "1" }
    );

    assert.equal(nonmatching.reviews.length, 0);

    const history = await reviewQueries.listMyReviews(
        userId
    );

    assert.equal(history.reviews.length, 1);
    assert.equal(history.reviews[0].storyId, storyId);
});

test("Review integration: rejects foreign private story", async () => {
    const { storyId } =
        await createCompletedReviewFixture();

    const otherUser = await createUser();

    await assert.rejects(
        reviewModel.saveReview(
            otherUser, storyId, { rating: 5 }
        ),
        { code: "LIBRARY_STORY_NOT_FOUND" }
    );

    await assert.rejects(
        reviewQueries.getRatingSummary(
            otherUser, storyId
        ),
        { code: "LIBRARY_STORY_NOT_FOUND" }
    );

    await assert.rejects(
        reviewQueries.listReviews(
            otherUser, storyId
        ),
        { code: "LIBRARY_STORY_NOT_FOUND" }
    );
});

test("Review integration: hidden review moderation", async () => {
    const { userId, storyId } =
        await createCompletedReviewFixture();

    await reviewModel.saveReview(
        userId, storyId, { rating: 5 }
    );

    await pool.execute(`
        UPDATE story_reviews
        SET status = 'hidden'
        WHERE user_id = ?
          AND story_id = ?
    `, [userId, storyId]);

    const summary = await reviewQueries.getRatingSummary(
        userId, storyId
    );

    assert.equal(summary.ratingCount, 0);

    const list = await reviewQueries.listReviews(
        userId, storyId
    );

    assert.equal(list.reviews.length, 0);

    await assert.rejects(
        reviewModel.saveReview(
            userId, storyId, { rating: 4 }
        ),
        { code: "REVIEW_MODERATED" }
    );

    await assert.rejects(
        reviewModel.deleteReview(userId, storyId),
        { code: "REVIEW_MODERATED" }
    );
});


test("Review HTTP integration: requires authentication", async () => {
    const result = await aiApiRequest(
        "/reviews/history"
    );

    assert.equal(result.status, 401);
});

test("Review HTTP integration: complete review lifecycle", async () => {
    const { userId, storyId } =
        await createCompletedReviewFixture();

    const cookie = await createApiCookie(userId);
    const path = "/reviews/" + storyId;

    const created = await aiApiRequest(
        path + "/mine",
        {
            cookie,
            method: "PUT",
            body: {
                rating: 5,
                reviewText: "Secret ending",
                containsSpoilers: true
            }
        }
    );

    assert.equal(created.status, 201);

    const summary = await aiApiRequest(
        path + "/summary", { cookie }
    );

    assert.equal(summary.status, 200);
    assert.equal(summary.body.averageRating, 5);

    const list = await aiApiRequest(
        path, { cookie }
    );

    assert.equal(list.status, 200);
    assert.equal(list.body.reviews[0].reviewText, null);

    const visible = await aiApiRequest(
        path + "?spoilers=include", { cookie }
    );

    assert.equal(
        visible.body.reviews[0].reviewText,
        "Secret ending"
    );

    const mine = await aiApiRequest(
        path + "/mine", { cookie }
    );

    assert.equal(mine.status, 200);
    assert.equal(mine.body.rating, 5);

    const updated = await aiApiRequest(
        path + "/mine",
        {
            cookie,
            method: "PUT",
            body: { rating: 4 }
        }
    );

    assert.equal(updated.status, 200);

    const history = await aiApiRequest(
        "/reviews/history", { cookie }
    );

    assert.equal(history.status, 200);
    assert.equal(history.body.reviews[0].rating, 4);

    const deleted = await aiApiRequest(
        path + "/mine",
        { cookie, method: "DELETE" }
    );

    assert.equal(deleted.status, 200);

    const missing = await aiApiRequest(
        path + "/mine", { cookie }
    );

    assert.equal(missing.status, 404);

    await assertBalance(userId, 1, 0);
});

test("Review HTTP integration: rejects incomplete story", async () => {
    const { userId, storyId } =
        await createInteractiveFixture();

    const cookie = await createApiCookie(userId);

    const result = await aiApiRequest(
        "/reviews/" + storyId + "/mine",
        {
            cookie,
            method: "PUT",
            body: { rating: 5 }
        }
    );

    assert.equal(result.status, 409);
    assert.equal(result.body.code, "STORY_NOT_COMPLETED");
});

test("Review HTTP integration: rejects invalid rating", async () => {
    const { userId, storyId } =
        await createCompletedReviewFixture();

    const cookie = await createApiCookie(userId);

    const result = await aiApiRequest(
        "/reviews/" + storyId + "/mine",
        {
            cookie,
            method: "PUT",
            body: { rating: 6 }
        }
    );

    assert.equal(result.status, 400);
});

test("Review HTTP integration: rejects injected user ID", async () => {
    const { userId, storyId } =
        await createCompletedReviewFixture();

    const cookie = await createApiCookie(userId);

    const result = await aiApiRequest(
        "/reviews/" + storyId + "/mine",
        {
            cookie,
            method: "PUT",
            body: {
                rating: 5,
                userId: "1"
            }
        }
    );

    assert.equal(result.status, 400);
});

test("Review HTTP integration: rejects untrusted origin", async () => {
    const { userId, storyId } =
        await createCompletedReviewFixture();

    const cookie = await createApiCookie(userId);

    const result = await aiApiRequest(
        "/reviews/" + storyId + "/mine",
        {
            cookie,
            method: "PUT",
            origin: "https://untrusted.example",
            body: { rating: 5 }
        }
    );

    assert.equal(result.status, 403);
});

test("Review HTTP integration: rejects foreign story", async () => {
    const { storyId } =
        await createCompletedReviewFixture();

    const otherUser = await createUser();
    const cookie = await createApiCookie(otherUser);

    const result = await aiApiRequest(
        "/reviews/" + storyId + "/summary",
        { cookie }
    );

    assert.equal(result.status, 404);
});

test("Review HTTP integration: rejects invalid filters", async () => {
    const userId = await createUser();
    const cookie = await createApiCookie(userId);

    const result = await aiApiRequest(
        "/reviews/history?sort=invalid",
        { cookie }
    );

    assert.equal(result.status, 400);
});

const publicationTestModel =
    require("../models/storyPublicationModel");

const publicationTestModeration =
    require("../models/storyModerationModel");

const publicationTestBranch =
    require("../models/storyReaderBranchModel");

async function createPublicationAdmin() {
    const userId = await createUser();

    await pool.execute(`
        UPDATE users
        SET role_id = (
            SELECT id FROM roles
            WHERE name = 'admin'
        )
        WHERE id = ?
    `, [userId]);

    return userId;
}

async function createPublicationFixture() {
    const fixture = await createInteractiveFixture();

    const publication =
        await publicationTestModel.submitPublication(
            fixture.userId,
            fixture.storyId,
            {
                allowReaderBranching: true,
                allowContributions: true
            }
        );

    return {
        ...fixture,
        ...publication
    };
}

async function approvePublicationFixture(fixture) {
    const adminId = await createPublicationAdmin();

    await publicationTestModeration.moderatePublication(
        adminId,
        fixture.publicationId,
        {
            action: "approve",
            reason: "Temporary integration test approval"
        }
    );

    return adminId;
}

test("Publication: submission creates pending snapshot", async () => {
    const fixture = await createPublicationFixture();

    assert.equal(fixture.status, "pending_review");
    assert.equal(fixture.versionNumber, 1);
    assert.equal(fixture.chapterCount, 1);
    assert.equal(fixture.choiceCount, 3);
    assert.ok(fixture.rootSnapshotId);
});

test("Publication: duplicate pending submission blocked", async () => {
    const fixture = await createPublicationFixture();

    await assert.rejects(
        publicationTestModel.submitPublication(
            fixture.userId,
            fixture.storyId,
            {}
        ),
        { code: "PUBLICATION_ALREADY_PENDING" }
    );
});

test("Publication: non-owner cannot submit story", async () => {
    const fixture = await createInteractiveFixture();
    const otherUser = await createUser();

    await assert.rejects(
        publicationTestModel.submitPublication(
            otherUser,
            fixture.storyId,
            {}
        ),
        { code: "LIBRARY_STORY_NOT_FOUND" }
    );
});

test("Publication: author can withdraw pending version", async () => {
    const fixture = await createPublicationFixture();

    const result =
        await publicationTestModel.withdrawPublication(
            fixture.userId,
            fixture.storyId,
            fixture.publicationId
        );

    assert.equal(result.status, "withdrawn");
});

test("Publication: admin approval makes story public", async () => {
    const fixture = await createPublicationFixture();

    await approvePublicationFixture(fixture);

    const [rows] = await pool.execute(`
        SELECT p.status, s.visibility
        FROM story_publications p
        JOIN ai_stories s ON s.id = p.story_id
        WHERE p.id = ?
    `, [fixture.publicationId]);

    assert.equal(rows[0].status, "published");
    assert.equal(rows[0].visibility, "public");
});

test("Publication: admin can reject submission", async () => {
    const fixture = await createPublicationFixture();
    const adminId = await createPublicationAdmin();

    await publicationTestModeration.moderatePublication(
        adminId,
        fixture.publicationId,
        {
            action: "reject",
            reason: "Temporary rejection test"
        }
    );

    const [rows] = await pool.execute(`
        SELECT status
        FROM story_publications
        WHERE id = ?
    `, [fixture.publicationId]);

    assert.equal(rows[0].status, "rejected");
});

test("Publication: ordinary user cannot approve", async () => {
    const fixture = await createPublicationFixture();
    const readerId = await createUser();

    await assert.rejects(
        publicationTestModeration.moderatePublication(
            readerId,
            fixture.publicationId,
            {
                action: "approve",
                reason: "Unauthorized test"
            }
        ),
        { code: "PUBLICATION_MODERATION_FORBIDDEN" }
    );
});

test("Publication: admin cannot approve own story", async () => {
    const fixture = await createPublicationFixture();

    await pool.execute(`
        UPDATE users
        SET role_id = (
            SELECT id FROM roles
            WHERE name = 'admin'
        )
        WHERE id = ?
    `, [fixture.userId]);

    await assert.rejects(
        publicationTestModeration.moderatePublication(
            fixture.userId,
            fixture.publicationId,
            {
                action: "approve",
                reason: "Self moderation test"
            }
        ),
        { code: "PUBLICATION_SELF_MODERATION" }
    );
});

test("Publication: newer approval supersedes previous version", async () => {
    const fixture = await createPublicationFixture();
    const adminId = await approvePublicationFixture(fixture);

    const second =
        await publicationTestModel.submitPublication(
            fixture.userId,
            fixture.storyId,
            {}
        );

    assert.equal(second.versionNumber, 2);

    await publicationTestModeration.moderatePublication(
        adminId,
        second.publicationId,
        {
            action: "approve",
            reason: "Second version approval"
        }
    );

    const [rows] = await pool.execute(`
        SELECT status
        FROM story_publications
        WHERE story_id = ?
        ORDER BY version_number
    `, [fixture.storyId]);

    assert.deepEqual(
        rows.map(row => row.status),
        ["superseded", "published"]
    );
});

test("Publication: unpublish also withdraws pending version", async () => {
    const fixture = await createPublicationFixture();

    await approvePublicationFixture(fixture);

    await publicationTestModel.submitPublication(
        fixture.userId,
        fixture.storyId,
        {}
    );

    const result =
        await publicationTestModel.unpublishStory(
            fixture.userId,
            fixture.storyId
        );

    assert.equal(result.visibility, "private");

    const [rows] = await pool.execute(`
        SELECT status
        FROM story_publications
        WHERE story_id = ?
        ORDER BY version_number
    `, [fixture.storyId]);

    assert.deepEqual(
        rows.map(row => row.status),
        ["unpublished", "withdrawn"]
    );
});

test("Publication: reader branch is private and free", async () => {
    const fixture = await createPublicationFixture();

    await approvePublicationFixture(fixture);

    const readerId = await createUser();

    const branch =
        await publicationTestBranch.createReaderBranch(
            readerId,
            fixture.publicationId,
            fixture.rootSnapshotId
        );

    assert.equal(branch.visibility, "private");
    assert.equal(branch.chargedCredits, 0);
    assert.equal(branch.copiedChapterCount, 1);
    assert.equal(branch.copiedChoiceCount, 3);
    assert.notEqual(branch.storyId, fixture.storyId);
    assert.equal((await getUsage(readerId)).length, 0);
});

test("Publication: copied reader branch cannot be published", async () => {
    const fixture = await createPublicationFixture();

    await approvePublicationFixture(fixture);

    const readerId = await createUser();

    const branch =
        await publicationTestBranch.createReaderBranch(
            readerId,
            fixture.publicationId,
            fixture.rootSnapshotId
        );

    await assert.rejects(
        publicationTestModel.submitPublication(
            readerId,
            branch.storyId,
            {}
        ),
        { code: "BRANCH_PUBLICATION_FORBIDDEN" }
    );
});


const publicationPublicQueries =
    require("../models/storyPublicQueryModel");

const publicationReading =
    require("../models/storyPublicReadingModel");

const publicationReadingQueries =
    require("../models/storyPublicReadingQueryModel");

test("Public discovery: pending story is inaccessible", async () => {
    const fixture = await createPublicationFixture();

    await assert.rejects(
        publicationPublicQueries.getPublicStory(
            fixture.storyId
        ),
        { code: "PUBLICATION_NOT_FOUND" }
    );
});

test("Public discovery: approved story is accessible", async () => {
    const fixture = await createPublicationFixture();

    await approvePublicationFixture(fixture);

    const story =
        await publicationPublicQueries.getPublicStory(
            fixture.storyId
        );

    assert.equal(
        story.publicationId,
        fixture.publicationId
    );
});

test("Public discovery: approved chapter includes choices", async () => {
    const fixture = await createPublicationFixture();

    await approvePublicationFixture(fixture);

    const chapter =
        await publicationPublicQueries.getPublicChapter(
            fixture.publicationId,
            fixture.rootSnapshotId
        );

    assert.equal(
        chapter.snapshotId,
        fixture.rootSnapshotId
    );

    assert.equal(chapter.choices.length, 3);
});

test("Public discovery: snapshot remains unchanged after live edit", async () => {
    const fixture = await createPublicationFixture();

    await approvePublicationFixture(fixture);

    const before =
        await publicationPublicQueries.getPublicChapter(
            fixture.publicationId,
            fixture.rootSnapshotId
        );

    await pool.execute(`
        UPDATE story_chapters
        SET content = ?
        WHERE id = ?
          AND story_id = ?
    `, [
        "Temporary private draft modification.",
        fixture.chapterId,
        fixture.storyId
    ]);

    const after =
        await publicationPublicQueries.getPublicChapter(
            fixture.publicationId,
            fixture.rootSnapshotId
        );

    assert.equal(after.content, before.content);
});

test("Public discovery: hidden story is inaccessible", async () => {
    const fixture = await createPublicationFixture();

    const adminId =
        await approvePublicationFixture(fixture);

    await publicationTestModeration.moderatePublication(
        adminId,
        fixture.publicationId,
        {
            action: "hide",
            reason: "Temporary visibility test"
        }
    );

    await assert.rejects(
        publicationPublicQueries.getPublicStory(
            fixture.storyId
        ),
        { code: "PUBLICATION_NOT_FOUND" }
    );
});

test("Public discovery: restored story is accessible", async () => {
    const fixture = await createPublicationFixture();

    const adminId =
        await approvePublicationFixture(fixture);

    await publicationTestModeration.moderatePublication(
        adminId,
        fixture.publicationId,
        {
            action: "hide",
            reason: "Temporary hide test"
        }
    );

    await publicationTestModeration.moderatePublication(
        adminId,
        fixture.publicationId,
        {
            action: "restore",
            reason: "Temporary restore test"
        }
    );

    const story =
        await publicationPublicQueries.getPublicStory(
            fixture.storyId
        );

    assert.equal(
        story.publicationId,
        fixture.publicationId
    );
});

test("Public reading: reader can start approved chapter", async () => {
    const fixture = await createPublicationFixture();

    await approvePublicationFixture(fixture);

    const readerId = await createUser();

    const session =
        await publicationReading.startPublicReading({
            userId: readerId,
            publicationId: fixture.publicationId,
            snapshotId: fixture.rootSnapshotId
        });

    assert.ok(session.sessionId);
    assert.equal(Number(session.readingPosition), 0);
    assert.equal((await getUsage(readerId)).length, 0);
});

test("Public reading: progress and resume position saved", async () => {
    const fixture = await createPublicationFixture();

    await approvePublicationFixture(fixture);

    const readerId = await createUser();

    const session =
        await publicationReading.startPublicReading({
            userId: readerId,
            publicationId: fixture.publicationId,
            snapshotId: fixture.rootSnapshotId
        });

    await publicationReading.savePublicReading({
        userId: readerId,
        sessionId: session.sessionId,
        position: 65.5
    });

    const resume =
        await publicationReadingQueries.getPublicResumePosition(
            readerId,
            fixture.publicationId
        );

    assert.equal(
        Number(resume.readingPosition),
        65.5
    );
});

test("Public reading: another user cannot update session", async () => {
    const fixture = await createPublicationFixture();

    await approvePublicationFixture(fixture);

    const readerId = await createUser();
    const otherUser = await createUser();

    const session =
        await publicationReading.startPublicReading({
            userId: readerId,
            publicationId: fixture.publicationId,
            snapshotId: fixture.rootSnapshotId
        });

    await assert.rejects(
        publicationReading.savePublicReading({
            userId: otherUser,
            sessionId: session.sessionId,
            position: 90
        }),
        { code: "PUBLIC_READING_SESSION_NOT_FOUND" }
    );
});

test("Public reading: finished session cannot be modified", async () => {
    const fixture = await createPublicationFixture();

    await approvePublicationFixture(fixture);

    const readerId = await createUser();

    const session =
        await publicationReading.startPublicReading({
            userId: readerId,
            publicationId: fixture.publicationId,
            snapshotId: fixture.rootSnapshotId
        });

    const finished =
        await publicationReading.savePublicReading({
            userId: readerId,
            sessionId: session.sessionId,
            position: 100,
            finish: true
        });

    assert.equal(finished.chapterCompleted, true);
    assert.equal(finished.sessionClosed, true);

    await assert.rejects(
        publicationReading.savePublicReading({
            userId: readerId,
            sessionId: session.sessionId,
            position: 50
        }),
        { code: "PUBLIC_READING_SESSION_CLOSED" }
    );
});


const publicationContributions =
    require("../models/storyContributionModel");

const publicationContributionReview =
    require("../models/storyContributionReviewModel");

const publicationReports =
    require("../models/storyReportModel");

const publicationReportResolution =
    require("../models/storyReportResolutionModel");

async function createContributionFixture() {
    const fixture = await createPublicationFixture();

    const adminId =
        await approvePublicationFixture(fixture);

    const contributorId = await createUser();

    const contribution =
        await publicationContributions.submitContribution(
            contributorId,
            fixture.publicationId,
            {
                parentSnapshotId: fixture.rootSnapshotId,
                contributionType: "continuation",
                title: "A New Adventure",
                content: "The reader discovers another secret."
            }
        );

    return {
        ...fixture,
        adminId,
        contributorId,
        contributionId: contribution.contributionId
    };
}

test("Contribution: reader can submit continuation", async () => {
    const fixture = await createContributionFixture();

    const [rows] = await pool.execute(`
        SELECT status, title
        FROM story_contributions
        WHERE id = ?
    `, [fixture.contributionId]);

    assert.equal(rows.length, 1);
    assert.equal(rows[0].status, "pending");
    assert.equal(rows[0].title, "A New Adventure");
});

test("Contribution: contributor can withdraw submission", async () => {
    const fixture = await createContributionFixture();

    await publicationContributions.withdrawContribution(
        fixture.contributorId,
        fixture.contributionId
    );

    const [rows] = await pool.execute(`
        SELECT status
        FROM story_contributions
        WHERE id = ?
    `, [fixture.contributionId]);

    assert.equal(rows[0].status, "withdrawn");
});

test("Contribution: author can reject submission", async () => {
    const fixture = await createContributionFixture();

    const result =
        await publicationContributionReview.reviewContribution(
            fixture.userId,
            fixture.storyId,
            fixture.contributionId,
            {
                action: "reject",
                reason: "Temporary rejection test"
            }
        );

    assert.equal(result.status, "rejected");
});

test("Contribution: acceptance creates continuable chapter", async () => {
    const fixture = await createContributionFixture();

    const result =
        await publicationContributionReview.reviewContribution(
            fixture.userId,
            fixture.storyId,
            fixture.contributionId,
            {
                action: "accept",
                reason: "Temporary acceptance test"
            }
        );

    assert.equal(result.status, "accepted");
    assert.ok(result.mergedChapterId);
    assert.equal(result.requiresNewPublication, true);

    const choices = await continuationChoices(
        fixture.storyId,
        result.mergedChapterId
    );

    assert.equal(choices.length, 1);
    assert.equal(choices[0].nextChapterId, null);

    const snapshot =
        await publicationPublicQueries.getPublicChapter(
            fixture.publicationId,
            fixture.rootSnapshotId
        );

    assert.equal(snapshot.choices.length, 3);
});

test("Contribution: inactive contributor cannot be accepted", async () => {
    const fixture = await createContributionFixture();

    await pool.execute(`
        UPDATE users
        SET email_verified_at = NULL
        WHERE id = ?
    `, [fixture.contributorId]);

    await assert.rejects(
        publicationContributionReview.reviewContribution(
            fixture.userId,
            fixture.storyId,
            fixture.contributionId,
            {
                action: "accept",
                reason: "Contributor eligibility test"
            }
        ),
        { code: "CONTRIBUTOR_UNAVAILABLE" }
    );
});

async function createReportFixture() {
    const fixture = await createPublicationFixture();

    const adminId =
        await approvePublicationFixture(fixture);

    const reporterId = await createUser();

    const report =
        await publicationReports.submitReport(
            reporterId,
            fixture.publicationId,
            {
                category: "spam",
                description: "Temporary report test"
            }
        );

    return {
        ...fixture,
        adminId,
        reporterId,
        reportId: report.reportId
    };
}

test("Report: reader can report published story", async () => {
    const fixture = await createReportFixture();

    const [rows] = await pool.execute(`
        SELECT status, category
        FROM story_reports
        WHERE id = ?
    `, [fixture.reportId]);

    assert.equal(rows.length, 1);
    assert.equal(rows[0].status, "pending");
    assert.equal(rows[0].category, "spam");
});

test("Report: duplicate open report is blocked", async () => {
    const fixture = await createReportFixture();

    await assert.rejects(
        publicationReports.submitReport(
            fixture.reporterId,
            fixture.publicationId,
            {
                category: "spam",
                description: "Duplicate report test"
            }
        ),
        { code: "REPORT_ALREADY_EXISTS" }
    );
});

test("Report: admin can review and resolve report", async () => {
    const fixture = await createReportFixture();

    const review =
        await publicationReportResolution.beginReportReview(
            fixture.adminId,
            fixture.reportId
        );

    assert.equal(review.status, "under_review");

    const resolution =
        await publicationReportResolution.resolveReport(
            fixture.adminId,
            fixture.reportId,
            {
                status: "resolved",
                reason: "Temporary resolution test"
            }
        );

    assert.equal(resolution.status, "resolved");
});

test("Report: ordinary reader cannot resolve report", async () => {
    const fixture = await createReportFixture();

    const otherUser = await createUser();

    await assert.rejects(
        publicationReportResolution.resolveReport(
            otherUser,
            fixture.reportId,
            {
                status: "resolved",
                reason: "Unauthorized resolution test"
            }
        ),
        { code: "PUBLICATION_MODERATION_FORBIDDEN" }
    );
});

test("Report: reporter cannot moderate own report", async () => {
    const fixture = await createReportFixture();

    await pool.execute(`
        UPDATE users
        SET role_id = (
            SELECT id FROM roles
            WHERE name = 'admin'
        )
        WHERE id = ?
    `, [fixture.reporterId]);

    await assert.rejects(
        publicationReportResolution.beginReportReview(
            fixture.reporterId,
            fixture.reportId
        ),
        { code: "REPORT_SELF_MODERATION" }
    );

    await assert.rejects(
        publicationReportResolution.resolveReport(
            fixture.reporterId,
            fixture.reportId,
            {
                status: "resolved",
                reason: "Self moderation test"
            }
        ),
        { code: "REPORT_SELF_MODERATION" }
    );
});


const publicationBookmarks =
    require("../models/storyBookmarkModel");

const publicationReviews =
    require("../models/storyReviewModel");

async function createNormalPublicationFixture() {
    const userId = await createUser();

    const req = generationRequest(userId);

    const { service } = setup(req.input);

    const story = await service.generateStory(req);

    assert.equal(story.status, "succeeded");

    const publication =
        await publicationTestModel.submitPublication(
            userId,
            story.storyId,
            {}
        );

    const fixture = {
        userId,
        storyId: story.storyId,
        chapterId: story.chapterId,
        ...publication
    };

    const adminId =
        await approvePublicationFixture(fixture);

    return {
        ...fixture,
        adminId
    };
}

test("Public library: reader can bookmark approved story", async () => {
    const fixture = await createPublicationFixture();

    await approvePublicationFixture(fixture);

    const readerId = await createUser();

    await publicationBookmarks.addBookmark(
        readerId,
        fixture.storyId
    );

    const [rows] = await pool.execute(`
        SELECT id
        FROM story_bookmarks
        WHERE user_id = ?
          AND story_id = ?
    `, [readerId, fixture.storyId]);

    assert.equal(rows.length, 1);
});

test("Public library: pending story cannot be bookmarked", async () => {
    const fixture = await createPublicationFixture();

    const readerId = await createUser();

    await assert.rejects(
        publicationBookmarks.addBookmark(
            readerId,
            fixture.storyId
        ),
        { code: "LIBRARY_STORY_NOT_FOUND" }
    );
});

test("Public library: duplicate bookmark is prevented", async () => {
    const fixture = await createPublicationFixture();

    await approvePublicationFixture(fixture);

    const readerId = await createUser();

    await publicationBookmarks.addBookmark(
        readerId,
        fixture.storyId
    );

    await publicationBookmarks.addBookmark(
        readerId,
        fixture.storyId
    );

    const [rows] = await pool.execute(`
        SELECT COUNT(*) AS total
        FROM story_bookmarks
        WHERE user_id = ?
          AND story_id = ?
    `, [readerId, fixture.storyId]);

    assert.equal(Number(rows[0].total), 1);
});

test("Public library: reader can remove bookmark", async () => {
    const fixture = await createPublicationFixture();

    await approvePublicationFixture(fixture);

    const readerId = await createUser();

    await publicationBookmarks.addBookmark(
        readerId,
        fixture.storyId
    );

    await publicationBookmarks.removeBookmark(
        readerId,
        fixture.storyId
    );

    const [rows] = await pool.execute(`
        SELECT id
        FROM story_bookmarks
        WHERE user_id = ?
          AND story_id = ?
    `, [readerId, fixture.storyId]);

    assert.equal(rows.length, 0);
});

test("Public library: hidden story cannot be bookmarked", async () => {
    const fixture = await createPublicationFixture();

    const adminId =
        await approvePublicationFixture(fixture);

    await publicationTestModeration.moderatePublication(
        adminId,
        fixture.publicationId,
        {
            action: "hide",
            reason: "Temporary bookmark visibility test"
        }
    );

    const readerId = await createUser();

    await assert.rejects(
        publicationBookmarks.addBookmark(
            readerId,
            fixture.storyId
        ),
        { code: "LIBRARY_STORY_NOT_FOUND" }
    );
});

test("Public reading: completed ending marks story complete", async () => {
    const fixture =
        await createNormalPublicationFixture();

    const readerId = await createUser();

    const session =
        await publicationReading.startPublicReading({
            userId: readerId,
            publicationId: fixture.publicationId,
            snapshotId: fixture.rootSnapshotId
        });

    const result =
        await publicationReading.savePublicReading({
            userId: readerId,
            sessionId: session.sessionId,
            position: 100,
            finish: true
        });

    assert.equal(result.chapterCompleted, true);
    assert.equal(result.endingCompleted, true);
    assert.equal(result.sessionClosed, true);
});

test("Public reading: unpublished chapter cannot be opened", async () => {
    const fixture =
        await createNormalPublicationFixture();

    const readerId = await createUser();

    await publicationTestModel.unpublishStory(
        fixture.userId,
        fixture.storyId
    );

    await assert.rejects(
        publicationReading.startPublicReading({
            userId: readerId,
            publicationId: fixture.publicationId,
            snapshotId: fixture.rootSnapshotId
        }),
        { code: "PUBLICATION_CHAPTER_NOT_FOUND" }
    );
});


const publicReviewQueries =
    require("../models/storyReviewQueryModel");

const publicCollections =
    require("../models/storyCollectionModel");

const publicCollectionQueries =
    require("../models/storyCollectionQueryModel");

async function completePublicStory(fixture, readerId) {
    const session =
        await publicationReading.startPublicReading({
            userId: readerId,
            publicationId: fixture.publicationId,
            snapshotId: fixture.rootSnapshotId
        });

    await publicationReading.savePublicReading({
        userId: readerId,
        sessionId: session.sessionId,
        position: 100,
        finish: true
    });
}

test("Public review: incomplete story cannot be reviewed", async () => {
    const fixture =
        await createNormalPublicationFixture();

    const readerId = await createUser();

    await assert.rejects(
        publicationReviews.saveReview(
            readerId,
            fixture.storyId,
            { rating: 5 }
        ),
        { code: "STORY_NOT_COMPLETED" }
    );
});

test("Public review: completed story can be rated", async () => {
    const fixture =
        await createNormalPublicationFixture();

    const readerId = await createUser();

    await completePublicStory(fixture, readerId);

    const review =
        await publicationReviews.saveReview(
            readerId,
            fixture.storyId,
            {
                rating: 5,
                reviewText: "An enjoyable story."
            }
        );

    assert.equal(review.rating, 5);
    assert.equal(review.created, true);

    const summary =
        await publicReviewQueries.getRatingSummary(
            readerId,
            fixture.storyId
        );

    assert.equal(summary.ratingCount, 1);
    assert.equal(summary.averageRating, 5);
    assert.equal(summary.reviewCount, 1);
});

test("Public review: rating can be edited and deleted", async () => {
    const fixture =
        await createNormalPublicationFixture();

    const readerId = await createUser();

    await completePublicStory(fixture, readerId);

    const first =
        await publicationReviews.saveReview(
            readerId,
            fixture.storyId,
            { rating: 5 }
        );

    const updated =
        await publicationReviews.saveReview(
            readerId,
            fixture.storyId,
            { rating: 4 }
        );

    assert.equal(updated.reviewId, first.reviewId);
    assert.equal(updated.created, false);
    assert.equal(updated.rating, 4);

    await publicationReviews.deleteReview(
        readerId,
        fixture.storyId
    );

    const summary =
        await publicReviewQueries.getRatingSummary(
            readerId,
            fixture.storyId
        );

    assert.equal(summary.ratingCount, 0);
    assert.equal(summary.averageRating, null);
});

test("Public review: spoilers are hidden by default", async () => {
    const fixture =
        await createNormalPublicationFixture();

    const readerId = await createUser();
    const viewerId = await createUser();

    await completePublicStory(fixture, readerId);

    await publicationReviews.saveReview(
        readerId,
        fixture.storyId,
        {
            rating: 4,
            reviewText: "The secret door is the ending.",
            containsSpoilers: true
        }
    );

    const hidden =
        await publicReviewQueries.listReviews(
            viewerId,
            fixture.storyId
        );

    assert.equal(hidden.reviews.length, 1);
    assert.equal(hidden.reviews[0].reviewText, null);
    assert.equal(hidden.reviews[0].spoilerHidden, true);

    const visible =
        await publicReviewQueries.listReviews(
            viewerId,
            fixture.storyId,
            { spoilers: "include" }
        );

    assert.equal(
        visible.reviews[0].reviewText,
        "The secret door is the ending."
    );
});

test("Public review: author review remains private", async () => {
    const fixture =
        await createNormalPublicationFixture();

    const readerId = await createUser();

    await completePublicStory(
        fixture,
        fixture.userId
    );

    await publicationReviews.saveReview(
        fixture.userId,
        fixture.storyId,
        {
            rating: 5,
            reviewText: "Private author review."
        }
    );

    const authorSummary =
        await publicReviewQueries.getRatingSummary(
            fixture.userId,
            fixture.storyId
        );

    const readerSummary =
        await publicReviewQueries.getRatingSummary(
            readerId,
            fixture.storyId
        );

    const readerReviews =
        await publicReviewQueries.listReviews(
            readerId,
            fixture.storyId
        );

    assert.equal(authorSummary.ratingCount, 1);
    assert.equal(readerSummary.ratingCount, 0);
    assert.equal(readerReviews.reviews.length, 0);
});

test("Public review: hidden story reviews are inaccessible", async () => {
    const fixture =
        await createNormalPublicationFixture();

    const readerId = await createUser();

    await completePublicStory(fixture, readerId);

    await publicationReviews.saveReview(
        readerId,
        fixture.storyId,
        { rating: 4 }
    );

    await publicationTestModeration.moderatePublication(
        fixture.adminId,
        fixture.publicationId,
        {
            action: "hide",
            reason: "Temporary review privacy test"
        }
    );

    await assert.rejects(
        publicReviewQueries.listReviews(
            readerId,
            fixture.storyId
        ),
        { code: "LIBRARY_STORY_NOT_FOUND" }
    );
});

test("Public collection: approved story can be saved", async () => {
    const fixture = await createPublicationFixture();

    await approvePublicationFixture(fixture);

    const readerId = await createUser();

    const collection =
        await publicCollections.createCollection(
            readerId,
            { name: "Public favourites" }
        );

    const result =
        await publicCollections.addStory(
            readerId,
            collection.collectionId,
            fixture.storyId
        );

    assert.equal(result.added, true);
    assert.equal(result.created, true);

    const details =
        await publicCollectionQueries.getCollection(
            readerId,
            collection.collectionId
        );

    assert.equal(details.stories.length, 1);

    assert.equal(
        details.stories[0].storyId,
        fixture.storyId
    );
});

test("Public collection: pending story cannot be saved", async () => {
    const fixture = await createPublicationFixture();

    const readerId = await createUser();

    const collection =
        await publicCollections.createCollection(
            readerId,
            { name: "Pending story test" }
        );

    await assert.rejects(
        publicCollections.addStory(
            readerId,
            collection.collectionId,
            fixture.storyId
        ),
        { code: "LIBRARY_STORY_NOT_FOUND" }
    );
});

test("Public collection: private draft title is not exposed", async () => {
    const fixture = await createPublicationFixture();

    await approvePublicationFixture(fixture);

    const readerId = await createUser();

    const collection =
        await publicCollections.createCollection(
            readerId,
            { name: "Snapshot privacy test" }
        );

    await publicCollections.addStory(
        readerId,
        collection.collectionId,
        fixture.storyId
    );

    const before =
        await publicCollectionQueries.getCollection(
            readerId,
            collection.collectionId
        );

    await pool.execute(`
        UPDATE ai_stories
        SET title = ?
        WHERE id = ?
    `, [
        "Unpublished private title",
        fixture.storyId
    ]);

    const after =
        await publicCollectionQueries.getCollection(
            readerId,
            collection.collectionId
        );

    assert.equal(
        after.stories[0].title,
        before.stories[0].title
    );

    assert.notEqual(
        after.stories[0].title,
        "Unpublished private title"
    );
});

test("Public collection: hidden story excluded from list and count", async () => {
    const fixture = await createPublicationFixture();

    const adminId =
        await approvePublicationFixture(fixture);

    const readerId = await createUser();

    const collection =
        await publicCollections.createCollection(
            readerId,
            { name: "Visibility test" }
        );

    await publicCollections.addStory(
        readerId,
        collection.collectionId,
        fixture.storyId
    );

    await publicationTestModeration.moderatePublication(
        adminId,
        fixture.publicationId,
        {
            action: "hide",
            reason: "Temporary collection visibility test"
        }
    );

    const details =
        await publicCollectionQueries.getCollection(
            readerId,
            collection.collectionId
        );

    const list =
        await publicCollectionQueries.listCollections(
            readerId
        );

    assert.equal(details.stories.length, 0);
    assert.equal(list.collections.length, 1);
    assert.equal(list.collections[0].storyCount, 0);
});


test("Publication API: authentication required", async () => {
    const response = await aiApiRequest(
        "/public/stories"
    );

    assert.equal(response.status, 401);
});

test("Publication API: authenticated discovery works", async () => {
    const fixture = await createPublicationFixture();

    await approvePublicationFixture(fixture);

    const readerId = await createUser();
    const cookie = await createApiCookie(readerId);

    const response = await aiApiRequest(
        "/public/stories",
        { cookie }
    );

    assert.equal(response.status, 200);
});

test("Publication API: approved story details accessible", async () => {
    const fixture = await createPublicationFixture();

    await approvePublicationFixture(fixture);

    const readerId = await createUser();
    const cookie = await createApiCookie(readerId);

    const response = await aiApiRequest(
        `/public/stories/${fixture.storyId}`,
        { cookie }
    );

    assert.equal(response.status, 200);
});

test("Publication API: pending story details inaccessible", async () => {
    const fixture = await createPublicationFixture();

    const readerId = await createUser();
    const cookie = await createApiCookie(readerId);

    const response = await aiApiRequest(
        `/public/stories/${fixture.storyId}`,
        { cookie }
    );

    assert.equal(response.status, 404);
});

test("Publication API: author can submit story", async () => {
    const fixture = await createInteractiveFixture();

    const cookie =
        await createApiCookie(fixture.userId);

    const response = await aiApiRequest(
        `/publications/${fixture.storyId}/submit`,
        {
            cookie,
            method: "POST",
            body: {
                allowReaderBranching: true,
                allowContributions: true
            }
        }
    );

    assert.equal(response.status, 201);
});

test("Publication API: invalid permissions rejected", async () => {
    const fixture = await createInteractiveFixture();

    const cookie =
        await createApiCookie(fixture.userId);

    const response = await aiApiRequest(
        `/publications/${fixture.storyId}/submit`,
        {
            cookie,
            method: "POST",
            body: {
                allowReaderBranching: "yes"
            }
        }
    );

    assert.equal(response.status, 400);
});

test("Publication API: foreign origin blocked", async () => {
    const fixture = await createInteractiveFixture();

    const cookie =
        await createApiCookie(fixture.userId);

    const response = await aiApiRequest(
        `/publications/${fixture.storyId}/submit`,
        {
            cookie,
            method: "POST",
            origin: "https://untrusted.example.invalid",
            body: {}
        }
    );

    assert.equal(response.status, 403);
});

test("Moderation API: ordinary reader denied", async () => {
    const readerId = await createUser();

    const cookie = await createApiCookie(readerId);

    const response = await aiApiRequest(
        "/moderation/publications",
        { cookie }
    );

    assert.equal(response.status, 403);
});

test("Moderation API: admin can approve publication", async () => {
    const fixture = await createPublicationFixture();

    const adminId = await createPublicationAdmin();
    const cookie = await createApiCookie(adminId);

    const response = await aiApiRequest(
        `/moderation/publications/${fixture.publicationId}/action`,
        {
            cookie,
            method: "POST",
            body: {
                action: "approve",
                reason: "Temporary HTTP approval test"
            }
        }
    );

    assert.equal(response.status, 200);

    const [rows] = await pool.execute(`
        SELECT status
        FROM story_publications
        WHERE id = ?
    `, [fixture.publicationId]);

    assert.equal(rows[0].status, "published");
});

test("Public reading API: pagination works", async () => {
    const readerId = await createUser();

    const cookie = await createApiCookie(readerId);

    for (const path of [
        "/public/reading/current?page=1",
        "/public/reading/completed?page=1",
        "/public/reading/history?page=1"
    ]) {
        const response = await aiApiRequest(
            path,
            { cookie }
        );

        assert.equal(response.status, 200, path);
    }
});

test("Public reading API: invalid pagination rejected", async () => {
    const readerId = await createUser();

    const cookie = await createApiCookie(readerId);

    for (const path of [
        "/public/reading/current?page=0",
        "/public/reading/completed?page=-1",
        "/public/reading/history?page=abc"
    ]) {
        const response = await aiApiRequest(
            path,
            { cookie }
        );

        assert.equal(response.status, 400, path);
    }
});

test("Moderation API: history pagination works", async () => {
    const fixture = await createPublicationFixture();

    const adminId =
        await approvePublicationFixture(fixture);

    const cookie = await createApiCookie(adminId);

    const response = await aiApiRequest(
        `/moderation/publications/${fixture.publicationId}/history?page=1`,
        { cookie }
    );

    assert.equal(response.status, 200);
});

const discoveryMetadataQueries =
    require("../models/storyPublicQueryModel");

const discoveryHomeModel =
    require("../models/storyDiscoveryModel");

test("Discovery metadata: generation persists preferences", async () => {
    const userId = await createUser();
    const req = generationRequest(userId);
    const { service } = setup(req.input);
    const result = await service.generateStory(req);

    const [rows] = await pool.execute(
        "SELECT genre, mood FROM ai_stories WHERE id = ?",
        [result.storyId]
    );

    assert.equal(rows.length, 1);
    assert.equal(rows[0].genre, req.input.genre);
    assert.equal(rows[0].mood, req.input.mood);
});

test("Discovery metadata: publication preserves preferences", async () => {
    const fixture = await createNormalPublicationFixture();

    const [rows] = await pool.execute(
        "SELECT genre, mood FROM story_publication_details WHERE publication_id = ?",
        [fixture.publicationId]
    );

    assert.equal(rows.length, 1);
    assert.equal(rows[0].genre, "fantasy");
    assert.equal(rows[0].mood, "happy");
});

test("Discovery metadata: approved snapshot remains immutable", async () => {
    const fixture = await createNormalPublicationFixture();

    await pool.execute(
        "UPDATE ai_stories SET genre = ?, mood = ? WHERE id = ?",
        ["mystery", "peaceful", fixture.storyId]
    );

    const result =
        await discoveryMetadataQueries.getPublicStory(
            fixture.storyId
        );

    assert.equal(result.genre, "fantasy");
    assert.equal(result.mood, "happy");
});

test("Discovery metadata: combined filters return matching story", async () => {
    const fixture = await createNormalPublicationFixture();

    const result =
        await discoveryMetadataQueries.listPublicStories({
            genre: "fantasy",
            mood: "happy",
            length: "short"
        });

    assert.ok(result.stories.some(
        story => story.storyId === fixture.storyId
    ));
});

test("Discovery home: approved stories are available", async () => {
    await createNormalPublicationFixture();

    const result = await discoveryHomeModel.getDiscoveryHome();

    assert.ok(result.storyOfTheDay);
    assert.ok(Array.isArray(result.latestStories));
    assert.ok(Array.isArray(result.collections));
    assert.equal(result.storyOfTheDay.aiGenerated, true);
});

test("Discovery dashboard: authenticated reader access", async () => {
    const userId = await createUser();
    const cookie = await createApiCookie(userId);

    const result = await aiApiRequest(
        "/discovery/dashboard",
        { cookie }
    );

    assert.equal(result.status, 200);
});

const curationTestModel =
    require("../models/storyCurationModel");

test("Curation: admin can feature and remove a story", async () => {
    const fixture = await createNormalPublicationFixture();

    try {
        await curationTestModel.setFeatured(
            fixture.adminId,
            fixture.publicationId,
            { displayOrder: 1 }
        );

        const stories = await curationTestModel.listFeatured();

        assert.ok(stories.some(
            story => story.publicationId === fixture.publicationId
        ));
    } finally {
        await curationTestModel.removeFeatured(
            fixture.adminId,
            fixture.publicationId
        );
    }

    const stories = await curationTestModel.listFeatured();

    assert.ok(!stories.some(
        story => story.publicationId === fixture.publicationId
    ));
});

test("Curation: ordinary reader cannot feature stories", async () => {
    const fixture = await createNormalPublicationFixture();
    const readerId = await createUser();

    await assert.rejects(
        () => curationTestModel.setFeatured(
            readerId,
            fixture.publicationId,
            { displayOrder: 1 }
        ),
        { code: "PUBLICATION_MODERATION_FORBIDDEN" }
    );
});

test("Curation: pending publication cannot be featured", async () => {
    const fixture = await createPublicationFixture();
    const adminId = await createPublicationAdmin();

    await assert.rejects(
        () => curationTestModel.setFeatured(
            adminId,
            fixture.publicationId,
            { displayOrder: 1 }
        ),
        { code: "PUBLICATION_NOT_FOUND" }
    );
});

test("Curation: hidden story excluded from featured results", async () => {
    const fixture = await createNormalPublicationFixture();

    try {
        await curationTestModel.setFeatured(
            fixture.adminId,
            fixture.publicationId,
            { displayOrder: 1 }
        );

        await require("../models/storyModerationModel")
            .moderatePublication(
                fixture.adminId,
                fixture.publicationId,
                { action: "hide", reason: "Integration test" }
            );

        const stories = await curationTestModel.listFeatured();

        assert.ok(!stories.some(
            story => story.publicationId === fixture.publicationId
        ));
    } finally {
        await curationTestModel.removeFeatured(
            fixture.adminId,
            fixture.publicationId
        );
    }
});

test("Curation: collection lifecycle", async () => {
    const fixture = await createNormalPublicationFixture();

    const collection = await curationTestModel.createCollection(
        fixture.adminId,
        {
            name: "Test collection " + fixture.publicationId,
            description: "Temporary integration test"
        }
    );

    try {
        await curationTestModel.addItem(
            fixture.adminId,
            collection.collectionId,
            fixture.publicationId,
            { displayOrder: 1 }
        );

        const result = await curationTestModel.getCollection(
            collection.collectionId
        );

        assert.equal(result.stories.length, 1);
        assert.equal(
            result.stories[0].publicationId,
            fixture.publicationId
        );

        await curationTestModel.removeItem(
            fixture.adminId,
            collection.collectionId,
            fixture.publicationId
        );

        const empty = await curationTestModel.getCollection(
            collection.collectionId
        );

        assert.equal(empty.stories.length, 0);

        await curationTestModel.updateCollection(
            fixture.adminId,
            collection.collectionId,
            {
                name: collection.name,
                isActive: false
            }
        );

        await assert.rejects(
            () => curationTestModel.getCollection(
                collection.collectionId
            ),
            { code: "PUBLICATION_NOT_FOUND" }
        );
    } finally {
        await curationTestModel.deleteCollection(
            fixture.adminId,
            collection.collectionId
        );
    }
});

test("Curation: hidden story excluded from collection", async () => {
    const fixture = await createNormalPublicationFixture();

    const collection = await curationTestModel.createCollection(
        fixture.adminId,
        { name: "Visibility test " + fixture.publicationId }
    );

    try {
        await curationTestModel.addItem(
            fixture.adminId,
            collection.collectionId,
            fixture.publicationId,
            {}
        );

        await require("../models/storyModerationModel")
            .moderatePublication(
                fixture.adminId,
                fixture.publicationId,
                { action: "hide", reason: "Integration test" }
            );

        const result = await curationTestModel.getCollection(
            collection.collectionId
        );

        assert.equal(result.stories.length, 0);
    } finally {
        await curationTestModel.deleteCollection(
            fixture.adminId,
            collection.collectionId
        );
    }
});

test("Curation API: ordinary reader denied admin access", async () => {
    const userId = await createUser();
    const cookie = await createApiCookie(userId);

    const result = await aiApiRequest(
        "/curation/admin/collections",
        { cookie }
    );

    assert.equal(result.status, 403);
});

test("Curation API: authenticated featured listing", async () => {
    const userId = await createUser();
    const cookie = await createApiCookie(userId);

    const result = await aiApiRequest(
        "/curation/featured",
        { cookie }
    );

    assert.equal(result.status, 200);
    assert.ok(Array.isArray(result.body.stories));
});

test("Curation API: admin featured listing", async () => {
    const adminId = await createPublicationAdmin();
    const cookie = await createApiCookie(adminId);

    const result = await aiApiRequest(
        "/curation/admin/featured",
        { cookie }
    );

    assert.equal(result.status, 200);
    assert.ok(Array.isArray(result.body.stories));
});

test("Curation API: admin collection management listing", async () => {
    const adminId = await createPublicationAdmin();
    const cookie = await createApiCookie(adminId);

    const result = await aiApiRequest(
        "/curation/admin/collections",
        { cookie }
    );

    assert.equal(result.status, 200);
    assert.ok(Array.isArray(result.body.collections));
});

test("Curation API: reader denied featured management", async () => {
    const userId = await createUser();
    const cookie = await createApiCookie(userId);

    const result = await aiApiRequest(
        "/curation/admin/featured",
        { cookie }
    );

    assert.equal(result.status, 403);
});

test("Curation: admin can inspect hidden collection items", async () => {
    const fixture = await createNormalPublicationFixture();

    const collection = await curationTestModel.createCollection(
        fixture.adminId,
        { name: "Admin test " + fixture.publicationId }
    );

    try {
        await curationTestModel.addItem(
            fixture.adminId,
            collection.collectionId,
            fixture.publicationId,
            {}
        );

        await require("../models/storyModerationModel")
            .moderatePublication(
                fixture.adminId,
                fixture.publicationId,
                { action: "hide", reason: "Integration test" }
            );

        const result = await curationTestModel.getAdminCollection(
            fixture.adminId,
            collection.collectionId
        );

        assert.equal(result.stories.length, 1);
        assert.equal(result.stories[0].status, "hidden");

        const publicResult = await curationTestModel.getCollection(
            collection.collectionId
        );

        assert.equal(publicResult.stories.length, 0);
    } finally {
        await curationTestModel.deleteCollection(
            fixture.adminId,
            collection.collectionId
        );
    }
});
