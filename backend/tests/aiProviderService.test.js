const test = require("node:test");
const assert = require("node:assert/strict");

const {
    generateAIText
} = require("../services/ai/aiProviderService");

const {
    validatePrompt,
    validateResponse
} = require("../services/ai/responseValidator");

const {
    classifyHTTPError
} = require("../services/ai/providerErrors");

const config = {
    enabled: true,
    timeout: 1000,
    gemini: {
        apiKey: "mock-gemini-key",
        model: "gemini-helium"
    },
    groq: {
        apiKey: "mock-groq-key",
        model: "openai/gpt-oss-120b"
    }
};

function response(status, data) {
    return {
        ok: status >= 200 && status < 300,
        status,
        json: async () => data
    };
}

function geminiSuccess() {
    return response(200, {
        candidates: [{
            finishReason: "STOP",
            content: {
                parts: [
                    { text: "A magical forest." }
                ]
            }
        }],
        usageMetadata: {
            promptTokenCount: 10,
            candidatesTokenCount: 20
        }
    });
}

function groqSuccess() {
    return response(200, {
        choices: [{
            finish_reason: "stop",
            message: {
                content: "A mysterious castle."
            }
        }],
        usage: {
            prompt_tokens: 10,
            completion_tokens: 20
        }
    });
}

function mockFetch(...results) {
    const calls = [];

    const fetchFn = async (url, options) => {
        calls.push({ url, options });

        assert.ok(
            results.length > 0,
            "Unexpected provider request"
        );

        const result = results.shift();

        if (result instanceof Error) {
            throw result;
        }

        return result;
    };

    return { fetchFn, calls };
}

test("1. Gemini successful generation", async () => {
    const mock = mockFetch(geminiSuccess());

    const result = await generateAIText("Write a story", {
        config,
        fetchFn: mock.fetchFn
    });

    assert.equal(result.provider, "gemini");
    assert.equal(result.text, "A magical forest.");
    assert.equal(result.usage.inputTokens, 10);
    assert.equal(result.usage.outputTokens, 20);
    assert.equal(mock.calls.length, 1);
    assert.equal(result.attempts.length, 1);
});

test("2. Gemini request uses secure header", async () => {
    const mock = mockFetch(geminiSuccess());

    await generateAIText("Write a story", {
        config,
        fetchFn: mock.fetchFn
    });

    const call = mock.calls[0];

    assert.equal(
        call.options.headers["x-goog-api-key"],
        "mock-gemini-key"
    );

    assert.ok(!call.url.includes("mock-gemini-key"));
});

test("3. Gemini rate limit triggers Groq", async () => {
    const mock = mockFetch(
        response(429, {}),
        groqSuccess()
    );

    const result = await generateAIText("Write a story", {
        config,
        fetchFn: mock.fetchFn
    });

    assert.equal(result.provider, "groq");
    assert.equal(result.attempts.length, 2);
    assert.equal(
        result.attempts[0].code,
        "RATE_LIMITED"
    );
    assert.equal(mock.calls.length, 2);
});

test("4. Gemini server failure triggers fallback", async () => {
    const mock = mockFetch(
        response(503, {}),
        groqSuccess()
    );

    const result = await generateAIText("Story", {
        config,
        fetchFn: mock.fetchFn
    });

    assert.equal(result.provider, "groq");
    assert.equal(mock.calls.length, 2);
});

test("5. Gemini network error triggers fallback", async () => {
    const mock = mockFetch(
        new TypeError("Network failure"),
        groqSuccess()
    );

    const result = await generateAIText("Story", {
        config,
        fetchFn: mock.fetchFn
    });

    assert.equal(result.provider, "groq");
    assert.equal(
        result.attempts[0].code,
        "NETWORK_ERROR"
    );
});

test("6. Gemini timeout triggers fallback", async () => {
    const error = new Error("Timeout");
    error.name = "TimeoutError";

    const mock = mockFetch(error, groqSuccess());

    const result = await generateAIText("Story", {
        config,
        fetchFn: mock.fetchFn
    });

    assert.equal(result.provider, "groq");
    assert.equal(
        result.attempts[0].code,
        "PROVIDER_TIMEOUT"
    );
});

test("7. Invalid API key prevents fallback", async () => {
    const mock = mockFetch(response(401, {}));

    await assert.rejects(
        generateAIText("Story", {
            config,
            fetchFn: mock.fetchFn
        }),
        { code: "PROVIDER_ACCESS_DENIED" }
    );

    assert.equal(mock.calls.length, 1);
});

test("8. Gemini safety refusal prevents fallback", async () => {
    const mock = mockFetch(response(200, {
        candidates: [{
            finishReason: "SAFETY"
        }]
    }));

    await assert.rejects(
        generateAIText("Story", {
            config,
            fetchFn: mock.fetchFn
        }),
        { code: "SAFETY_REFUSAL" }
    );

    assert.equal(mock.calls.length, 1);
});

test("9. Gemini blocked prompt prevents fallback", async () => {
    const mock = mockFetch(response(200, {
        promptFeedback: {
            blockReason: "SAFETY"
        }
    }));

    await assert.rejects(
        generateAIText("Story", {
            config,
            fetchFn: mock.fetchFn
        }),
        { code: "SAFETY_REFUSAL" }
    );

    assert.equal(mock.calls.length, 1);
});

test("10. Both providers fail", async () => {
    const mock = mockFetch(
        response(429, {}),
        response(503, {})
    );

    await assert.rejects(
        generateAIText("Story", {
            config,
            fetchFn: mock.fetchFn
        }),
        error => {
            assert.equal(error.attempts.length, 2);
            assert.equal(
                error.code,
                "PROVIDER_UNAVAILABLE"
            );
            return true;
        }
    );

    assert.equal(mock.calls.length, 2);
});

test("11. Groq safety refusal", async () => {
    const mock = mockFetch(
        response(429, {}),
        response(200, {
            choices: [{
                finish_reason: "content_filter"
            }]
        })
    );

    await assert.rejects(
        generateAIText("Story", {
            config,
            fetchFn: mock.fetchFn
        }),
        { code: "SAFETY_REFUSAL" }
    );

    assert.equal(mock.calls.length, 2);
});

test("12. Disabled generation makes no requests", async () => {
    const mock = mockFetch();

    await assert.rejects(
        generateAIText("Story", {
            config: {
                ...config,
                enabled: false
            },
            fetchFn: mock.fetchFn
        }),
        { code: "AI_GENERATION_DISABLED" }
    );

    assert.equal(mock.calls.length, 0);
});

test("13. Empty prompt rejected", () => {
    assert.throws(
        () => validatePrompt("   "),
        { code: "INVALID_AI_PROMPT" }
    );
});

test("14. Oversized prompt rejected", () => {
    assert.throws(
        () => validatePrompt("a".repeat(20001)),
        { code: "INVALID_AI_PROMPT" }
    );
});

test("15. Empty response rejected", () => {
    assert.throws(
        () => validateResponse(" "),
        { code: "EMPTY_AI_RESPONSE" }
    );
});

test("16. Oversized response rejected", () => {
    assert.throws(
        () => validateResponse("a".repeat(50001)),
        { code: "AI_RESPONSE_TOO_LARGE" }
    );
});

test("17. Prompt and response whitespace trimmed", () => {
    assert.equal(validatePrompt(" Story "), "Story");
    assert.equal(validateResponse(" Text "), "Text");
});

test("18. Invalid provider JSON rejected", async () => {
    const mock = mockFetch({
        ok: true,
        status: 200,
        json: async () => {
            throw new SyntaxError("Invalid JSON");
        }
    });

    await assert.rejects(
        generateAIText("Story", {
            config,
            fetchFn: mock.fetchFn
        }),
        { code: "INVALID_PROVIDER_RESPONSE" }
    );

    assert.equal(mock.calls.length, 1);
});

test("19. Incomplete Gemini response rejected", async () => {
    const mock = mockFetch(response(200, {
        candidates: [{
            finishReason: "MAX_TOKENS"
        }]
    }));

    await assert.rejects(
        generateAIText("Story", {
            config,
            fetchFn: mock.fetchFn
        }),
        { code: "INCOMPLETE_AI_RESPONSE" }
    );

    assert.equal(mock.calls.length, 1);
});

test("20. Missing Gemini API key rejected", async () => {
    const mock = mockFetch();

    await assert.rejects(
        generateAIText("Story", {
            config: {
                ...config,
                gemini: {
                    ...config.gemini,
                    apiKey: ""
                }
            },
            fetchFn: mock.fetchFn
        }),
        { code: "GEMINI_KEY_MISSING" }
    );

    assert.equal(mock.calls.length, 0);
});

test("21. HTTP error classification", () => {
    assert.equal(classifyHTTPError(429).retryable, true);
    assert.equal(classifyHTTPError(500).retryable, true);
    assert.equal(classifyHTTPError(408).retryable, true);
    assert.equal(classifyHTTPError(400).retryable, false);
    assert.equal(classifyHTTPError(401).retryable, false);
    assert.equal(classifyHTTPError(403).retryable, false);
});

test("22. Gemini internal thought text excluded", async () => {
    const mock = mockFetch(response(200, {
        candidates: [{
            finishReason: "STOP",
            content: {
                parts: [
                    { text: "Internal text", thought: true },
                    { text: "Final story" }
                ]
            }
        }]
    }));

    const result = await generateAIText("Story", {
        config,
        fetchFn: mock.fetchFn
    });

    assert.equal(result.text, "Final story");
});

test("23. Groq authorization and model configuration", async () => {
    const mock = mockFetch(
        response(429, {}),
        groqSuccess()
    );

    await generateAIText("Story", {
        config,
        fetchFn: mock.fetchFn
    });

    const call = mock.calls[1];

    assert.equal(
        call.options.headers.Authorization,
        "Bearer mock-groq-key"
    );

    assert.equal(
        JSON.parse(call.options.body).model,
        config.groq.model
    );

    assert.ok(!call.url.includes("mock-groq-key"));
});
