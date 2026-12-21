const { getAIConfig } = require("../../config/aiConfig");

const {
    AIProviderError
} = require("./providerErrors");

const {
    validatePrompt
} = require("./responseValidator");

const {
    generateWithGemini
} = require("./geminiProvider");

const {
    generateWithGroq
} = require("./groqProvider");

async function generateAIText(prompt, options = {}) {
    const config = options.config || getAIConfig();

    if (!config.enabled) {
        throw new AIProviderError("AI_GENERATION_DISABLED");
    }

    const validPrompt = validatePrompt(prompt);
    const fetchFn = options.fetchFn || global.fetch;

    const attempts = [];

    try {
        const result = await generateWithGemini(
            validPrompt, config, fetchFn
        );

        attempts.push({
            provider: "gemini",
            status: "succeeded"
        });

        return { ...result, attempts };

    } catch (error) {
        attempts.push({
            provider: "gemini",
            status: "failed",
            code: error.code || "UNKNOWN_ERROR"
        });

        if (!(error instanceof AIProviderError) ||
            !error.retryable) {
            error.attempts = attempts;
            throw error;
        }
    }

    try {
        const result = await generateWithGroq(
            validPrompt, config, fetchFn
        );

        attempts.push({
            provider: "groq",
            status: "succeeded"
        });

        return { ...result, attempts };

    } catch (error) {
        attempts.push({
            provider: "groq",
            status: "failed",
            code: error.code || "UNKNOWN_ERROR"
        });

        error.attempts = attempts;
        throw error;
    }
}

module.exports = { generateAIText };