const {
    AIProviderError,
    requestJSON
} = require("./providerErrors");

const {
    validateResponse,
    validateTokenCount
} = require("./responseValidator");

async function generateWithGroq(
    prompt, config, fetchFn = global.fetch
) {
    if (!config.groq.apiKey) {
        throw new AIProviderError("GROQ_KEY_MISSING");
    }

    const model = config.groq.model;

    const data = await requestJSON(
        fetchFn,
        "https://api.groq.com/openai/v1/chat/completions",
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: "Bearer " + config.groq.apiKey
            },
            body: JSON.stringify({
                model,
                messages: [{
                    role: "user",
                    content: prompt
                }],
                temperature: 0.8,
                max_completion_tokens: 4096
            })
        },
        config.timeout
    );

    const choice = data?.choices?.[0];

    if (choice?.finish_reason === "content_filter" ||
        choice?.message?.refusal) {
        throw new AIProviderError("SAFETY_REFUSAL");
    }

    if (choice?.finish_reason !== "stop") {
        throw new AIProviderError("INCOMPLETE_AI_RESPONSE");
    }

    return {
        provider: "groq",
        model,
        text: validateResponse(choice?.message?.content),
        usage: {
            inputTokens: validateTokenCount(data.usage?.prompt_tokens),
            outputTokens: validateTokenCount(data.usage?.completion_tokens)
        }
    };
}

module.exports = { generateWithGroq };