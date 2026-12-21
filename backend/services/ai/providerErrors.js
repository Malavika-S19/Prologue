class AIProviderError extends Error {
    constructor(code, retryable = false) {
        super(code);
        this.name = "AIProviderError";
        this.code = code;
        this.retryable = retryable;
    }
}

function classifyHTTPError(status) {
    if (status === 429) {
        return new AIProviderError("RATE_LIMITED", true);
    }

    if (status === 408 || status >= 500) {
        return new AIProviderError("PROVIDER_UNAVAILABLE", true);
    }

    if (status === 401 || status === 403) {
        return new AIProviderError("PROVIDER_ACCESS_DENIED");
    }

    return new AIProviderError("PROVIDER_REQUEST_REJECTED");
}

function isTimeout(error, signal) {
    return signal.aborted ||
        error?.name === "TimeoutError" ||
        error?.name === "AbortError";
}

async function requestJSON(fetchFn, url, options, timeout) {
    const signal = AbortSignal.timeout(timeout);

    let response;

    try {
        response = await fetchFn(url, {
            ...options,
            redirect: "error",
            signal
        });
    } catch (error) {
        if (isTimeout(error, signal)) {
            throw new AIProviderError("PROVIDER_TIMEOUT", true);
        }

        throw new AIProviderError("NETWORK_ERROR", true);
    }

    if (!response ||
        typeof response.ok !== "boolean" ||
        !Number.isInteger(response.status) ||
        response.status < 100 ||
        response.status > 599) {
        throw new AIProviderError("INVALID_PROVIDER_RESPONSE");
    }

    if (!response.ok) {
        throw classifyHTTPError(response.status);
    }

    let data;

    try {
        data = await response.json();
    } catch (error) {
        if (isTimeout(error, signal)) {
            throw new AIProviderError("PROVIDER_TIMEOUT", true);
        }

        throw new AIProviderError("INVALID_PROVIDER_RESPONSE");
    }

    if (signal.aborted) {
        throw new AIProviderError("PROVIDER_TIMEOUT", true);
    }

    if (!data || typeof data !== "object" ||
        Array.isArray(data)) {
        throw new AIProviderError("INVALID_PROVIDER_RESPONSE");
    }

    return data;
}

module.exports = {
    AIProviderError,
    classifyHTTPError,
    requestJSON
};