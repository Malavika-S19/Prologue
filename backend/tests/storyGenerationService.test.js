"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
    createStoryGenerationService,
    mapProviderFailure
} = require("../services/ai/storyGenerationService");

const input = {
    storyType: "normal",
    genre: "fantasy",
    mood: "happy",
    length: "short",
    language: "en"
};

const request = {
    userId: "1",
    input,
    idempotencyKey: "generation-test-001"
};

const story = {
    title: "The Hidden Library",
    description: "A magical adventure.",
    chapterTitle: "The Secret Door",
    content: "A reader discovers a magical library.",
    contextSummary: "The reader finds a secret library.",
    language: "en",
    length: "short",
    choices: []
};

function makeError(code) {
    return Object.assign(
        new Error(code),
        { code }
    );
}

function setup(overrides = {}) {
    const calls = [];

    const defaults = {
        getAIConfig: () => ({
            enabled: true
        }),

        reserveCredits: async data => {
            calls.push(["reserve", data]);

            return {
                created: true,
                requestId: "101",
                status: "reserved",
                creditStatus: "reserved"
            };
        },

        startProcessing: async data => {
            calls.push(["start", data]);

            return {
                started: true,
                status: "processing"
            };
        },

        generateAIText: async prompt => {
            calls.push(["provider", prompt]);

            return {
                text: JSON.stringify(story)
            };
        },

        completeGeneration: async data => {
            calls.push(["complete", data]);

            return {
                completed: true,
                requestId: "101",
                storyId: "201",
                chapterId: "301",
                status: "succeeded",
                creditStatus: "charged",
                chargedCredits: 1
            };
        },

        releaseCredits: async data => {
            calls.push(["release", data]);

            return {
                released: true,
                status: "failed",
                creditStatus: "released",
                failureCode: data.failureCode,
                refundedCredits: 1
            };
        }
    };

    const service =
        createStoryGenerationService({
            ...defaults,
            ...overrides
        });

    return {
        service,
        calls,
        names: () =>
            calls.map(call => call[0])
    };
}

test("successful generation follows correct order", async () => {
    const ctx = setup();

    const result =
        await ctx.service.generateStory(request);

    assert.deepEqual(ctx.names(), [
        "reserve",
        "start",
        "provider",
        "complete"
    ]);

    assert.equal(result.status, "succeeded");
    assert.equal(result.storyId, "201");
    assert.equal(result.chapterId, "301");
    assert.equal(result.chargedCredits, 1);
});

test("disabled generation does not reserve credits", async () => {
    const ctx = setup({
        getAIConfig: () => ({
            enabled: false
        })
    });

    await assert.rejects(
        () => ctx.service.generateStory(request),
        { code: "AI_GENERATION_DISABLED" }
    );

    assert.deepEqual(ctx.names(), []);
});

test("invalid preferences do not reserve credits", async () => {
    const ctx = setup();

    await assert.rejects(
        () => ctx.service.generateStory({
            ...request,
            input: {
                ...input,
                genre: "invalid"
            }
        }),
        { code: "INVALID_STORY_GENRE" }
    );

    assert.deepEqual(ctx.names(), []);
});

test("invalid user ID does not reserve credits", async () => {
    const ctx = setup();

    await assert.rejects(
        () => ctx.service.generateStory({
            ...request,
            userId: "invalid"
        }),
        { code: "INVALID_USER_ID" }
    );

    assert.deepEqual(ctx.names(), []);
});

test("unresolved Surprise Me cannot generate", async () => {
    const ctx = setup();

    await assert.rejects(
        () => ctx.service.generateStory({
            ...request,
            input: {
                surpriseMe: true
            }
        }),
        { code: "UNRESOLVED_STORY_PREFERENCES" }
    );

    assert.deepEqual(ctx.names(), []);
});

test("reservation receives server generated hash", async () => {
    const ctx = setup();

    await ctx.service.generateStory(request);

    const reservation = ctx.calls[0][1];

    assert.equal(
        reservation.operation,
        "normal_short"
    );

    assert.match(
        reservation.requestHash,
        /^[a-f0-9]{64}$/
    );

    assert.equal(
        reservation.idempotencyKey,
        request.idempotencyKey
    );
});

for (const code of [
    "INSUFFICIENT_AI_CREDITS",
    "AI_GENERATION_IN_PROGRESS",
    "AI_IDEMPOTENCY_CONFLICT"
]) {
    test(`reservation failure ${code} stops generation`, async () => {
        const ctx = setup({
            reserveCredits: async () => {
                throw makeError(code);
            }
        });

        await assert.rejects(
            () => ctx.service.generateStory(request),
            { code }
        );

        assert.deepEqual(ctx.names(), []);
    });
}

for (const [status, creditStatus] of [
    ["reserved", "reserved"],
    ["processing", "reserved"],
    ["succeeded", "charged"],
    ["failed", "released"],
    ["cancelled", "released"]
]) {
    test(`duplicate ${status} never calls provider`, async () => {
        const ctx = setup({
            reserveCredits: async () => ({
                created: false,
                requestId: "101",
                status,
                creditStatus,
                storyId: status === "succeeded"
                    ? "201"
                    : null
            })
        });

        const result =
            await ctx.service.generateStory(request);

        assert.equal(result.duplicate, true);
        assert.equal(result.status, status);
        assert.equal(result.creditStatus, creditStatus);
        assert.deepEqual(ctx.names(), []);
    });
}

test("worker without processing ownership does not call AI", async () => {
    const ctx = setup({
        startProcessing: async () => ({
            started: false,
            status: "processing"
        })
    });

    const result =
        await ctx.service.generateStory(request);

    assert.equal(result.duplicate, true);
    assert.deepEqual(ctx.names(), ["reserve"]);
});

for (const [providerCode, failureCode] of [
    ["PROVIDER_TIMEOUT", "PROVIDER_TIMEOUT"],
    ["RATE_LIMITED", "RATE_LIMITED"],
    ["SAFETY_REFUSAL", "SAFETY_REFUSAL"],
    ["INVALID_PROVIDER_RESPONSE", "INVALID_AI_RESPONSE"],
    ["NETWORK_ERROR", "PROVIDER_FAILED"],
    ["UNKNOWN_ERROR", "PROVIDER_FAILED"]
]) {
    test(`provider failure ${providerCode} releases credits`, async () => {
        const ctx = setup({
            generateAIText: async () => {
                throw makeError(providerCode);
            }
        });

        const result =
            await ctx.service.generateStory(request);

        assert.equal(result.status, "failed");
        assert.equal(result.creditStatus, "released");
        assert.equal(result.failureCode, failureCode);
        assert.equal(result.refundedCredits, 1);

        assert.deepEqual(ctx.names(), [
            "reserve",
            "start",
            "release"
        ]);
    });
}

test("invalid AI JSON releases credits", async () => {
    const ctx = setup({
        generateAIText: async () => ({
            text: "not valid JSON"
        })
    });

    const result =
        await ctx.service.generateStory(request);

    assert.equal(
        result.failureCode,
        "INVALID_AI_RESPONSE"
    );

    assert.equal(result.creditStatus, "released");
    assert.ok(!ctx.names().includes("complete"));
});

test("wrong AI language releases credits", async () => {
    const ctx = setup({
        generateAIText: async () => ({
            text: JSON.stringify({
                ...story,
                language: "ml"
            })
        })
    });

    const result =
        await ctx.service.generateStory(request);

    assert.equal(
        result.failureCode,
        "INVALID_AI_RESPONSE"
    );
});

test("reader supplied title reaches settlement", async () => {
    const ctx = setup();

    await ctx.service.generateStory({
        ...request,
        input: {
            ...input,
            title: "My Story"
        }
    });

    const settlement = ctx.calls.find(
        call => call[0] === "complete"
    )[1];

    assert.equal(
        settlement.story.title,
        "My Story"
    );
});

test("interactive generation reaches settlement", async () => {
    const ctx = setup({
        generateAIText: async () => ({
            text: JSON.stringify({
                ...story,
                choices: [
                    "Open the door",
                    "Read the book",
                    "Explore the stairs"
                ]
            })
        })
    });

    await ctx.service.generateStory({
        ...request,
        input: {
            ...input,
            storyType: "interactive"
        }
    });

    assert.equal(
        ctx.calls[0][1].operation,
        "interactive_start"
    );

    const settlement = ctx.calls.find(
        call => call[0] === "complete"
    )[1];

    assert.equal(
        settlement.story.choices.length,
        3
    );
});

for (const [code, failureCode] of [
    ["AI_RESERVATION_EXPIRED", "RESERVATION_EXPIRED"],
    ["AI_USER_INELIGIBLE", "USER_INELIGIBLE"]
]) {
    test(`processing rejection ${code} releases credits`, async () => {
        const ctx = setup({
            startProcessing: async () => {
                throw makeError(code);
            }
        });

        const result =
            await ctx.service.generateStory(request);

        assert.equal(result.failureCode, failureCode);

        assert.deepEqual(ctx.names(), [
            "reserve",
            "release"
        ]);
    });

    test(`settlement rejection ${code} releases credits`, async () => {
        const ctx = setup({
            completeGeneration: async () => {
                throw makeError(code);
            }
        });

        const result =
            await ctx.service.generateStory(request);

        assert.equal(result.failureCode, failureCode);
        assert.equal(result.creditStatus, "released");
    });
}

test("uncertain processing never calls AI or refunds", async () => {
    const ctx = setup({
        startProcessing: async () => {
            throw makeError("ECONNRESET");
        }
    });

    await assert.rejects(
        () => ctx.service.generateStory(request),
        {
            code: "AI_PROCESSING_RECONCILIATION_REQUIRED",
            requestId: "101"
        }
    );

    assert.deepEqual(ctx.names(), ["reserve"]);
});

test("uncertain settlement does not blindly refund", async () => {
    const ctx = setup({
        completeGeneration: async () => {
            throw makeError("ECONNRESET");
        }
    });

    await assert.rejects(
        () => ctx.service.generateStory(request),
        {
            code: "AI_SETTLEMENT_RECONCILIATION_REQUIRED",
            requestId: "101"
        }
    );

    assert.ok(!ctx.names().includes("release"));
});

test("failed refund requires reconciliation", async () => {
    const ctx = setup({
        generateAIText: async () => {
            throw makeError("PROVIDER_TIMEOUT");
        },

        releaseCredits: async () => {
            throw makeError("ECONNRESET");
        }
    });

    await assert.rejects(
        () => ctx.service.generateStory(request),
        {
            code: "AI_SETTLEMENT_RECONCILIATION_REQUIRED",
            requestId: "101"
        }
    );
});

test("provider failure mapper handles missing error", () => {
    assert.equal(
        mapProviderFailure(null),
        "PROVIDER_FAILED"
    );
});

const {
    generateAIText: realGenerateAIText
} = require("../services/ai/aiProviderService");

function setupLoggingGeneration(failAt = "") {
    const events = [];
    const records = [];

    const ctx = setup({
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

        startProviderAttempt: async data => {
            events.push("before");
            records.push(data);

            if (failAt === "before") {
                throw makeError("ECONNRESET");
            }

            return {
                started: failAt !== "invalid-before"
            };
        },

        finishProviderAttempt: async data => {
            events.push("after");
            records.push(data);

            if (failAt === "after") {
                throw makeError("ECONNRESET");
            }

            return {
                finished: failAt !== "invalid-after"
            };
        },

        generateAIText: async (prompt, options) => {
            assert.equal(options.requireLogging, true);

            return realGenerateAIText(prompt, {
                ...options,

                fetchFn: async () => {
                    events.push("fetch");

                    return {
                        ok: true,
                        status: 200,

                        json: async () => ({
                            candidates: [{
                                finishReason:
                                    failAt === "safety"
                                        ? "SAFETY"
                                        : "STOP",

                                content: {
                                    parts: [{
                                        text: JSON.stringify(story)
                                    }]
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

    return { ...ctx, events, records };
}

test("Generation logging: successful request", async () => {
    const ctx = setupLoggingGeneration();

    const result =
        await ctx.service.generateStory(request);

    assert.deepEqual(ctx.events, [
        "before",
        "fetch",
        "after"
    ]);

    assert.equal(ctx.records[0].userId, "1");
    assert.equal(ctx.records[0].requestId, "101");
    assert.equal(ctx.records[0].provider, "gemini");

    assert.equal(
        ctx.records[1].outcome.status,
        "succeeded"
    );

    assert.equal(result.creditStatus, "charged");
    assert.equal(result.chargedCredits, 1);

    assert.deepEqual(ctx.names(), [
        "reserve",
        "start",
        "complete"
    ]);
});

for (const [stage, expectedEvents] of [
    ["before", ["before"]],
    ["after", ["before", "fetch", "after"]],
    ["invalid-before", ["before"]],
    ["invalid-after", ["before", "fetch", "after"]]
]) {
    test(`Generation logging: ${stage} preserves reservation`, async () => {
        const ctx = setupLoggingGeneration(stage);

        await assert.rejects(
            ctx.service.generateStory(request),
            {
                code: "AI_PROVIDER_LOGGING_RECONCILIATION_REQUIRED",
                requestId: "101"
            }
        );

        assert.deepEqual(
            ctx.events,
            expectedEvents
        );

        assert.deepEqual(ctx.names(), [
            "reserve",
            "start"
        ]);
    });
}

test("Generation logging: recorded provider failure refunds", async () => {
    const ctx = setupLoggingGeneration("safety");

    const result =
        await ctx.service.generateStory(request);

    assert.deepEqual(ctx.events, [
        "before",
        "fetch",
        "after"
    ]);

    assert.equal(
        ctx.records[1].outcome.status,
        "safety_refused"
    );

    assert.equal(result.creditStatus, "released");
    assert.equal(result.failureCode, "SAFETY_REFUSAL");

    assert.deepEqual(ctx.names(), [
        "reserve",
        "start",
        "release"
    ]);
});

