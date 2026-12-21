"use strict";

const { performance } = require("node:perf_hooks");

const { getAIConfig } = require("../../config/aiConfig");

const {
    AIProviderError
} = require("./providerErrors");

const {
    AIProviderLoggingError
} = require("./providerLoggingErrors");

const {
    validatePrompt
} = require("./responseValidator");

const {
    generateWithGemini
} = require("./geminiProvider");

const {
    generateWithGroq
} = require("./groqProvider");

const KNOWN_ERROR_CODES = new Set([
    "PROVIDER_TIMEOUT",
    "PROVIDER_UNAVAILABLE",
    "NETWORK_ERROR",
    "RATE_LIMITED",
    "PROVIDER_ACCESS_DENIED",
    "PROVIDER_REQUEST_REJECTED",
    "INVALID_PROVIDER_RESPONSE",
    "INVALID_AI_RESPONSE",
    "SAFETY_REFUSAL",
    "INVALID_PROMPT",
    "AI_GENERATION_DISABLED"
]);

function safeErrorCode(error) {
    return KNOWN_ERROR_CODES.has(error?.code)
        ? error.code
        : "UNKNOWN_ERROR";
}

function failureStatus(code) {
    switch (code) {
        case "PROVIDER_TIMEOUT":
            return "timeout";

        case "RATE_LIMITED":
            return "rate_limited";

        case "SAFETY_REFUSAL":
            return "safety_refused";

        default:
            return "failed";
    }
}

function validateHooks(options) {
    const before = options.beforeAttempt;
    const after = options.afterAttempt;

    if (
        before === undefined &&
        after === undefined &&
        options.requireLogging !== true
    ) {
        return;
    }

    if (
        typeof before !== "function" ||
        typeof after !== "function"
    ) {
        throw new AIProviderLoggingError(
            "configuration",
            null,
            null
        );
    }
}

async function runHook(
    hook,
    stage,
    metadata,
    outcome
) {
    if (hook === undefined) {
        return;
    }

    try {
        if (stage === "before") {
            await hook(metadata);
        } else {
            await hook(metadata, outcome);
        }
    } catch {
        throw new AIProviderLoggingError(
            stage,
            metadata.provider,
            metadata.attemptNumber
        );
    }
}

async function runProviderAttempt({
    provider,
    attemptNumber,
    adapter,
    prompt,
    config,
    fetchFn,
    options
}) {
    const metadata = Object.freeze({
        provider,
        attemptNumber,
        model: config[provider].model
    });

    await runHook(
        options.beforeAttempt,
        "before",
        metadata
    );

    let httpStatus = null;

    const observedFetch = async (...args) => {
        const response = await fetchFn(...args);

        if (
            Number.isInteger(response?.status) &&
            response.status >= 100 &&
            response.status <= 599
        ) {
            httpStatus = response.status;
        }

        return response;
    };

    const started = performance.now();

    let result;
    let providerError;
    let failed = false;

    try {
        result = await adapter(
            prompt,
            config,
            observedFetch
        );
    } catch (error) {
        failed = true;
        providerError = error;
    }

    const latencyMs = Math.max(
        0,
        Math.round(performance.now() - started)
    );

    let outcome;

    if (failed) {
        const errorCode =
            safeErrorCode(providerError);

        outcome = Object.freeze({
            status: failureStatus(errorCode),
            errorCode,
            latencyMs,
            httpStatus,
            inputTokens: null,
            outputTokens: null
        });
    } else {
        outcome = Object.freeze({
            status: "succeeded",
            errorCode: null,
            latencyMs,
            httpStatus,
            inputTokens:
                result.usage?.inputTokens ?? null,
            outputTokens:
                result.usage?.outputTokens ?? null
        });
    }

    // Logging is deliberately outside the provider
    // try/catch. A logging failure must not trigger
    // another provider call.

    await runHook(
        options.afterAttempt,
        "after",
        metadata,
        outcome
    );

    return {
        failed,
        result,
        providerError,
        outcome
    };
}

async function generateAIText(
    prompt,
    options = {}
) {
    const config =
        options.config || getAIConfig();

    if (!config.enabled) {
        throw new AIProviderError(
            "AI_GENERATION_DISABLED"
        );
    }

    const validPrompt = validatePrompt(prompt);
    const fetchFn = options.fetchFn || global.fetch;

    validateHooks(options);

    const attempts = [];

    const providers = [
        {
            provider: "gemini",
            adapter: generateWithGemini
        },
        {
            provider: "groq",
            adapter: generateWithGroq
        }
    ];

    for (let index = 0;
        index < providers.length;
        index++
    ) {
        const current = providers[index];

        const attempt = await runProviderAttempt({
            provider: current.provider,
            attemptNumber: index + 1,
            adapter: current.adapter,
            prompt: validPrompt,
            config,
            fetchFn,
            options
        });

        if (!attempt.failed) {
            attempts.push({
                provider: current.provider,
                status: "succeeded"
            });

            return {
                ...attempt.result,
                attempts
            };
        }

        const error = attempt.providerError;

        attempts.push({
            provider: current.provider,
            status: "failed",
            code: safeErrorCode(error)
        });

        const canFallback =
            index === 0 &&
            error instanceof AIProviderError &&
            error.retryable === true;

        if (!canFallback) {
            const finalError =
                error instanceof Error
                    ? error
                    : new AIProviderError(
                        "UNKNOWN_ERROR"
                    );

            finalError.attempts = attempts;

            throw finalError;
        }
    }

    throw new AIProviderError(
        "PROVIDER_FAILED"
    );
}

module.exports = {
    generateAIText
};
