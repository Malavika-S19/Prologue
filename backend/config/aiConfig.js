function getAIConfig() {
    const timeout = Number(
        process.env.AI_REQUEST_TIMEOUT_MS || 60000
    );

    const enabledValue =
        process.env.ENABLE_AI_GENERATION || "false";

    const primary =
        process.env.AI_PRIMARY_PROVIDER || "gemini";

    const fallback =
        process.env.AI_FALLBACK_PROVIDER || "groq";

    const attempts = Number(
        process.env.AI_MAX_PROVIDER_ATTEMPTS || 2
    );

    if (!["true", "false"].includes(enabledValue)) {
        throw new Error("Invalid AI enable configuration.");
    }

    if (!Number.isInteger(timeout) ||
        timeout < 1000 || timeout > 120000) {
        throw new Error("Invalid AI timeout configuration.");
    }

    if (primary !== "gemini" || fallback !== "groq") {
        throw new Error("Unsupported AI provider order.");
    }

    if (attempts !== 2) {
        throw new Error("Unsupported AI attempt limit.");
    }

    const geminiModel =
        process.env.GEMINI_MODEL || "gemini-helium";

    const groqModel =
        process.env.GROQ_MODEL || "openai/gpt-oss-120b";

    if (!/^[a-zA-Z0-9._-]{1,100}$/.test(geminiModel)) {
        throw new Error("Invalid Gemini model.");
    }

    if (!/^[a-zA-Z0-9._/-]{1,150}$/.test(groqModel)) {
        throw new Error("Invalid Groq model.");
    }

    return {
        enabled: enabledValue === "true",
        timeout,
        gemini: {
            apiKey: process.env.GEMINI_API_KEY,
            model: geminiModel
        },
        groq: {
            apiKey: process.env.GROQ_API_KEY,
            model: groqModel
        }
    };
}

module.exports = { getAIConfig };
