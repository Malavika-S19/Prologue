const { AIProviderError } = require("./providerErrors");

function validateResponse(text) {
    if (typeof text !== "string" || !text.trim()) {
        throw new AIProviderError("EMPTY_AI_RESPONSE");
    }

    const content = text.trim();

    if (content.length > 50000) {
        throw new AIProviderError("AI_RESPONSE_TOO_LARGE");
    }

    return content;
}

function validatePrompt(prompt) {
    if (typeof prompt !== "string" ||
        !prompt.trim() ||
        prompt.length > 20000) {
        throw new AIProviderError("INVALID_AI_PROMPT");
    }

    return prompt.trim();
}

function validateTokenCount(value) {
    if (value === null || value === undefined) {
        return null;
    }

    if (!Number.isSafeInteger(value) ||
        value < 0 ||
        value > 4294967295) {
        throw new AIProviderError("INVALID_TOKEN_USAGE");
    }

    return value;
}

function validateGeminiParts(parts) {
    if (!Array.isArray(parts)) {
        throw new AIProviderError("INVALID_PROVIDER_RESPONSE");
    }

    for (const part of parts) {
        if (!part || typeof part !== "object") {
            throw new AIProviderError("INVALID_PROVIDER_RESPONSE");
        }

        if (part.text !== undefined &&
            typeof part.text !== "string") {
            throw new AIProviderError("INVALID_PROVIDER_RESPONSE");
        }
    }

    return parts
        .filter(part => part.thought !== true)
        .map(part => part.text || "")
        .join("");
}

module.exports = {
    validateResponse,
    validatePrompt,
    validateTokenCount,
    validateGeminiParts
};