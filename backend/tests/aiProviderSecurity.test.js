const test = require("node:test");
const assert = require("node:assert/strict");

const {
    getAIConfig
} = require("../config/aiConfig");

const {
    validateTokenCount,
    validateGeminiParts
} = require("../services/ai/responseValidator");

const {
    requestJSON
} = require("../services/ai/providerErrors");

const invalidConfig = [
    ["ENABLE_AI_GENERATION", "invalid"],
    ["AI_REQUEST_TIMEOUT_MS", "500"],
    ["AI_REQUEST_TIMEOUT_MS", "150000"],
    ["AI_REQUEST_TIMEOUT_MS", "abc"],
    ["AI_PRIMARY_PROVIDER", "unknown"],
    ["AI_FALLBACK_PROVIDER", "unknown"],
    ["AI_MAX_PROVIDER_ATTEMPTS", "5"],
    ["GEMINI_MODEL", "../invalid"],
    ["GROQ_MODEL", "invalid model"]
];

for (const [key, value] of invalidConfig) {
    test("Reject invalid configuration: " + key + "=" + value, () => {
        const original = process.env[key];

        try {
            process.env[key] = value;
            assert.throws(() => getAIConfig());
        } finally {
            if (original === undefined) {
                delete process.env[key];
            } else {
                process.env[key] = original;
            }
        }
    });
}

test("Valid token counts accepted", () => {
    assert.equal(validateTokenCount(0), 0);
    assert.equal(validateTokenCount(100), 100);
    assert.equal(validateTokenCount(null), null);
    assert.equal(validateTokenCount(undefined), null);
    assert.equal(validateTokenCount(4294967295), 4294967295);
});

test("Invalid token counts rejected", () => {
    for (const value of [-1, 1.5, "10", NaN, Infinity, 4294967296]) {
        assert.throws(
            () => validateTokenCount(value),
            { code: "INVALID_TOKEN_USAGE" }
        );
    }
});

test("Invalid Gemini parts rejected", () => {
    for (const value of [null, {}, "text", [null], [{text: 123}]]) {
        assert.throws(
            () => validateGeminiParts(value),
            { code: "INVALID_PROVIDER_RESPONSE" }
        );
    }
});

test("Gemini thought content excluded", () => {
    assert.equal(
        validateGeminiParts([
            { text: "Internal", thought: true },
            { text: "Story" }
        ]),
        "Story"
    );
});

test("Redirect protection enforced", async () => {
    await requestJSON(
        async (url, options) => {
            assert.equal(options.redirect, "error");
            assert.ok(options.signal instanceof AbortSignal);

            return {
                ok: true,
                status: 200,
                json: async () => ({ success: true })
            };
        },
        "https://example.invalid",
        { redirect: "follow" },
        1000
    );
});

test("Invalid response envelope rejected", async () => {
    for (const value of [null, {}, {ok: true, status: 999}]) {
        await assert.rejects(
            requestJSON(
                async () => value,
                "https://example.invalid",
                {},
                1000
            ),
            { code: "INVALID_PROVIDER_RESPONSE" }
        );
    }
});

test("Invalid JSON structures rejected", async () => {
    for (const value of [null, [], "text", 123]) {
        await assert.rejects(
            requestJSON(
                async () => ({
                    ok: true,
                    status: 200,
                    json: async () => value
                }),
                "https://example.invalid",
                {},
                1000
            ),
            { code: "INVALID_PROVIDER_RESPONSE" }
        );
    }
});

test("Timeout during response reading classified correctly", async () => {
    await assert.rejects(
        requestJSON(
            async () => ({
                ok: true,
                status: 200,
                json: async () => {
                    const error = new Error("Timeout");
                    error.name = "TimeoutError";
                    throw error;
                }
            }),
            "https://example.invalid",
            {},
            1000
        ),
        {
            code: "PROVIDER_TIMEOUT",
            retryable: true
        }
    );
});

test("Sensitive network error details not exposed", async () => {
    await assert.rejects(
        requestJSON(
            async () => {
                throw new Error("Sensitive mock API key");
            },
            "https://example.invalid",
            {},
            1000
        ),
        error => {
            assert.equal(error.message, "NETWORK_ERROR");
            assert.equal(error.code, "NETWORK_ERROR");
            return true;
        }
    );
});
