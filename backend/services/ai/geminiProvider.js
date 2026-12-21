const {
    AIProviderError,
    requestJSON
} = require("./providerErrors");

const {
    validateResponse,
    validateTokenCount,
    validateGeminiParts
} = require("./responseValidator");

async function generateWithGemini(
    prompt, config, fetchFn = global.fetch
) {
    if (!config.gemini.apiKey) {
        throw new AIProviderError("GEMINI_KEY_MISSING");
    }

    const model = config.gemini.model;

    const url =
        "https://generativelanguage.googleapis.com/v1beta/models/" +
        encodeURIComponent(model) +
        ":generateContent";

    const data = await requestJSON(
        fetchFn,
        url,
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "x-goog-api-key": config.gemini.apiKey
            },
            body: JSON.stringify({
                contents: [{
                    role: "user",
                    parts: [{ text: prompt }]
                }],
                generationConfig: {
                    temperature: 0.8,
                    maxOutputTokens: 4096
                }
            })
        },
        config.timeout
    );

    const candidate = data?.candidates?.[0];

    if (data?.promptFeedback?.blockReason ||
        ["SAFETY", "BLOCKLIST", "PROHIBITED_CONTENT",
         "SPII", "RECITATION"].includes(candidate?.finishReason)) {
        throw new AIProviderError("SAFETY_REFUSAL");
    }

    if (candidate?.finishReason !== "STOP") {
        throw new AIProviderError("INCOMPLETE_AI_RESPONSE");
    }

    const text = validateGeminiParts(candidate?.content?.parts);

    return {
        provider: "gemini",
        model,
        text: validateResponse(text),
        usage: {
            inputTokens: validateTokenCount(data.usageMetadata?.promptTokenCount),
            outputTokens: validateTokenCount(data.usageMetadata?.candidatesTokenCount)
        }
    };
}

module.exports = { generateWithGemini };