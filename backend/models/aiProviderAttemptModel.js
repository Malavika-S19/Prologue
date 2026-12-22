"use strict";

const pool = require("../config/db");

const {
    validateUserId
} = require("./aiCreditTransactionModel");

const PROVIDERS = Object.freeze([
    "gemini",
    "groq"
]);

const FINAL_STATUSES = Object.freeze([
    "succeeded",
    "failed",
    "timeout",
    "rate_limited",
    "safety_refused"
]);

const RETRYABLE_CODES = Object.freeze([
    "PROVIDER_TIMEOUT",
    "PROVIDER_UNAVAILABLE",
    "NETWORK_ERROR",
    "RATE_LIMITED"
]);

class AIProviderAttemptError extends Error {
    constructor(code) {
        super(code);
        this.name = "AIProviderAttemptError";
        this.code = code;
    }
}

function validateRequestId(requestId) {
    try {
        return validateUserId(requestId);
    } catch {
        throw new AIProviderAttemptError(
            "INVALID_AI_REQUEST_ID"
        );
    }
}

function validateAttemptNumber(attemptNumber) {
    if (attemptNumber !== 1 && attemptNumber !== 2) {
        throw new AIProviderAttemptError(
            "INVALID_PROVIDER_ATTEMPT_NUMBER"
        );
    }
}

function validateProvider(provider, attemptNumber) {
    if (!PROVIDERS.includes(provider)) {
        throw new AIProviderAttemptError(
            "INVALID_AI_PROVIDER"
        );
    }

    const expectedProvider =
        attemptNumber === 1 ? "gemini" : "groq";

    if (provider !== expectedProvider) {
        throw new AIProviderAttemptError(
            "INVALID_PROVIDER_ORDER"
        );
    }
}

function validateModel(model) {
    if (
        typeof model !== "string" ||
        !/^[A-Za-z0-9._/-]{1,150}$/.test(model)
    ) {
        throw new AIProviderAttemptError(
            "INVALID_PROVIDER_MODEL"
        );
    }
}

function optionalUnsignedInteger(value, code) {
    if (value === undefined || value === null) {
        return null;
    }

    if (
        !Number.isSafeInteger(value) ||
        value < 0 ||
        value > 4294967295
    ) {
        throw new AIProviderAttemptError(code);
    }

    return value;
}

function validateOutcome(outcome) {
    if (
        !outcome ||
        typeof outcome !== "object" ||
        Array.isArray(outcome) ||
        !FINAL_STATUSES.includes(outcome.status)
    ) {
        throw new AIProviderAttemptError(
            "INVALID_PROVIDER_OUTCOME"
        );
    }

    const inputTokens = optionalUnsignedInteger(
        outcome.inputTokens,
        "INVALID_INPUT_TOKEN_COUNT"
    );

    const outputTokens = optionalUnsignedInteger(
        outcome.outputTokens,
        "INVALID_OUTPUT_TOKEN_COUNT"
    );

    const latencyMs = optionalUnsignedInteger(
        outcome.latencyMs,
        "INVALID_PROVIDER_LATENCY"
    );

    const httpStatus = outcome.httpStatus ?? null;

    if (
        httpStatus !== null &&
        (
            !Number.isInteger(httpStatus) ||
            httpStatus < 100 ||
            httpStatus > 599
        )
    ) {
        throw new AIProviderAttemptError(
            "INVALID_PROVIDER_HTTP_STATUS"
        );
    }

    const errorCode = outcome.errorCode ?? null;

    if (
        errorCode !== null &&
        (
            typeof errorCode !== "string" ||
            !/^[A-Z0-9_]{1,100}$/.test(errorCode)
        )
    ) {
        throw new AIProviderAttemptError(
            "INVALID_PROVIDER_ERROR_CODE"
        );
    }

    if (
        (outcome.status === "succeeded" &&
            errorCode !== null) ||
        (outcome.status !== "succeeded" &&
            errorCode === null)
    ) {
        throw new AIProviderAttemptError(
            "INVALID_PROVIDER_ERROR_STATE"
        );
    }

    const expectedStatus = {
        PROVIDER_TIMEOUT: "timeout",
        RATE_LIMITED: "rate_limited",
        SAFETY_REFUSAL: "safety_refused"
    };

    if (
        errorCode !== null &&
        outcome.status !== (
            expectedStatus[errorCode] || "failed"
        )
    ) {
        throw new AIProviderAttemptError(
            "INVALID_PROVIDER_ERROR_STATE"
        );
    }

    return {
        status: outcome.status,
        inputTokens,
        outputTokens,
        latencyMs,
        httpStatus,
        errorCode
    };
}

async function withLockedRequest(
    userId,
    requestId,
    action
) {
    validateUserId(userId);
    validateRequestId(requestId);

    const connection = await pool.getConnection();

    let transactionStarted = false;
    let destroyed = false;

    try {
        await connection.query(
            "SET SESSION time_zone = '+00:00'"
        );

        await connection.query(
            "SET TRANSACTION ISOLATION LEVEL READ COMMITTED"
        );

        await connection.beginTransaction();

        transactionStarted = true;

        const [users] = await connection.execute(`
            SELECT
                status,
                email_verified_at
            FROM users
            WHERE id = CAST(? AS UNSIGNED)
            FOR UPDATE
        `, [userId]);

        if (users.length !== 1) {
            throw new AIProviderAttemptError(
                "AI_USER_NOT_FOUND"
            );
        }

        const [requests] = await connection.execute(`
            SELECT
                status,
                credit_status,
                (
                    reservation_expires_at >
                    UTC_TIMESTAMP()
                ) AS not_expired
            FROM ai_generation_requests
            WHERE id = CAST(? AS UNSIGNED)
              AND user_id = CAST(? AS UNSIGNED)
            FOR UPDATE
        `, [requestId, userId]);

        if (requests.length !== 1) {
            throw new AIProviderAttemptError(
                "AI_REQUEST_NOT_FOUND"
            );
        }

        const result = await action(
            connection,
            users[0],
            requests[0]
        );

        await connection.commit();

        transactionStarted = false;

        return result;

    } catch (error) {
        if (transactionStarted) {
            try {
                await connection.rollback();
            } catch {
                connection.destroy();
                destroyed = true;
            }
        }

        throw error;

    } finally {
        if (!destroyed) {
            connection.release();
        }
    }
}

async function startProviderAttempt({
    userId,
    requestId,
    attemptNumber,
    provider,
    model
}) {
    validateAttemptNumber(attemptNumber);
    validateProvider(provider, attemptNumber);
    validateModel(model);

    return withLockedRequest(
        userId,
        requestId,
        async (connection, user, request) => {
            if (
                user.status !== "active" ||
                !user.email_verified_at
            ) {
                throw new AIProviderAttemptError(
                    "AI_USER_INELIGIBLE"
                );
            }

            if (
                request.status !== "processing" ||
                request.credit_status !== "reserved"
            ) {
                throw new AIProviderAttemptError(
                    "AI_REQUEST_NOT_PROCESSING"
                );
            }

            if (Number(request.not_expired) !== 1) {
                throw new AIProviderAttemptError(
                    "AI_RESERVATION_EXPIRED"
                );
            }

            const [attempts] = await connection.execute(`
                SELECT
                    attempt_number,
                    provider,
                    status,
                    error_code
                FROM ai_provider_attempts
                WHERE request_id = CAST(? AS UNSIGNED)
                ORDER BY attempt_number
                FOR UPDATE
            `, [requestId]);

            if (
                attempts.some(
                    row =>
                        row.attempt_number === attemptNumber
                )
            ) {
                throw new AIProviderAttemptError(
                    "AI_PROVIDER_ATTEMPT_ALREADY_EXISTS"
                );
            }

            if (
                attempts.some(
                    row =>
                        row.status === "started" ||
                        row.status === "succeeded"
                )
            ) {
                throw new AIProviderAttemptError(
                    "AI_PROVIDER_ATTEMPT_BLOCKED"
                );
            }

            if (attemptNumber === 1) {
                if (attempts.length !== 0) {
                    throw new AIProviderAttemptError(
                        "INVALID_PROVIDER_ATTEMPT_SEQUENCE"
                    );
                }
            } else {
                const previous = attempts[0];

                if (
                    attempts.length !== 1 ||
                    previous.attempt_number !== 1 ||
                    previous.provider !== "gemini" ||
                    !RETRYABLE_CODES.includes(
                        previous.error_code
                    )
                ) {
                    throw new AIProviderAttemptError(
                        "AI_PROVIDER_FALLBACK_NOT_ALLOWED"
                    );
                }
            }

            const [result] = await connection.execute(`
                INSERT INTO ai_provider_attempts (
                    request_id,
                    attempt_number,
                    provider,
                    model_name,
                    status,
                    started_at
                )
                VALUES (
                    ?, ?, ?, ?,
                    'started',
                    UTC_TIMESTAMP()
                )
            `, [
                requestId,
                attemptNumber,
                provider,
                model
            ]);

            if (result.affectedRows !== 1) {
                throw new AIProviderAttemptError(
                    "AI_PROVIDER_ATTEMPT_START_FAILED"
                );
            }

            const [rows] = await connection.query(`
                SELECT CAST(
                    LAST_INSERT_ID() AS CHAR
                ) AS id
            `);

            return {
                started: true,
                attemptId: rows[0].id,
                requestId,
                attemptNumber,
                provider,
                status: "started"
            };
        }
    );
}

async function finishProviderAttempt({
    userId,
    requestId,
    attemptNumber,
    outcome
}) {
    validateAttemptNumber(attemptNumber);

    const final = validateOutcome(outcome);

    return withLockedRequest(
        userId,
        requestId,
        async connection => {
            const [rows] = await connection.execute(`
                SELECT
                    CAST(id AS CHAR) AS id,
                    status
                FROM ai_provider_attempts
                WHERE request_id = CAST(? AS UNSIGNED)
                  AND attempt_number = ?
                FOR UPDATE
            `, [
                requestId,
                attemptNumber
            ]);

            if (rows.length !== 1) {
                throw new AIProviderAttemptError(
                    "AI_PROVIDER_ATTEMPT_NOT_FOUND"
                );
            }

            if (rows[0].status !== "started") {
                throw new AIProviderAttemptError(
                    "AI_PROVIDER_ATTEMPT_ALREADY_FINISHED"
                );
            }

            const [result] = await connection.execute(`
                UPDATE ai_provider_attempts
                SET
                    status = ?,
                    input_tokens = ?,
                    output_tokens = ?,
                    latency_ms = ?,
                    http_status = ?,
                    error_code = ?,
                    completed_at = UTC_TIMESTAMP()
                WHERE id = CAST(? AS UNSIGNED)
                  AND status = 'started'
            `, [
                final.status,
                final.inputTokens,
                final.outputTokens,
                final.latencyMs,
                final.httpStatus,
                final.errorCode,
                rows[0].id
            ]);

            if (result.affectedRows !== 1) {
                throw new AIProviderAttemptError(
                    "AI_PROVIDER_ATTEMPT_FINISH_FAILED"
                );
            }

            return {
                finished: true,
                attemptId: rows[0].id,
                requestId,
                attemptNumber,
                status: final.status
            };
        }
    );
}

module.exports = {
    AIProviderAttemptError,
    startProviderAttempt,
    finishProviderAttempt
};
