"use strict";

class AIProviderLoggingError extends Error {
    constructor(stage, provider, attemptNumber) {
        super("AI_PROVIDER_LOGGING_RECONCILIATION_REQUIRED");

        this.name = "AIProviderLoggingError";
        this.code =
            "AI_PROVIDER_LOGGING_RECONCILIATION_REQUIRED";

        this.stage = stage;
        this.provider = provider;
        this.attemptNumber = attemptNumber;
        this.retryable = false;
    }
}

module.exports = {
    AIProviderLoggingError
};
