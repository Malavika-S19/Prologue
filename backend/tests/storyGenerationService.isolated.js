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


