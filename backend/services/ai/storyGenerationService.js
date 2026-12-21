"use strict";

const {
    getAIConfig
} = require("../../config/aiConfig");

const {
    validateUserId,
    reserveCredits
} = require("../../models/aiCreditTransactionModel");

const {
    startProcessing,
    completeGeneration,
    releaseCredits
} = require("../../models/aiCreditSettlementModel");

const {
    startProviderAttempt,
    finishProviderAttempt
} = require("../../models/aiProviderAttemptModel");

const {
    generateAIText
} = require("./aiProviderService");

const {
    AIProviderLoggingError
} = require("./providerLoggingErrors");

const {
    createStoryRequestIdentity
} = require("./storyRequestIdentity");

const {
    buildConfirmedStoryPrompt
} = require("./storyPromptBuilder");

const {
    validateStoryResponse
} = require("./storyResponseValidator");

const {
    getContinuationContext, findContinuationRequest
} = require("../../models/storyContinuationModel");

const {
    createContinuationIdentity,
    buildContinuationPrompt
} = require("./storyContinuationPrompt");

const {
    validateContinuationResponse
} = require("./storyContinuationValidator");

class StoryGenerationError extends Error {
    constructor(code, requestId = null) {
        super(code);
        this.name = "StoryGenerationError";
        this.code = code;
        this.requestId = requestId;
    }
}

function mapProviderFailure(error) {
    switch (error?.code) {
        case "PROVIDER_TIMEOUT":
            return "PROVIDER_TIMEOUT";

        case "RATE_LIMITED":
            return "RATE_LIMITED";

        case "SAFETY_REFUSAL":
            return "SAFETY_REFUSAL";

        case "INVALID_PROVIDER_RESPONSE":
        case "INVALID_AI_RESPONSE":
            return "INVALID_AI_RESPONSE";

        default:
            return "PROVIDER_FAILED";
    }
}

function createStoryGenerationService(
    dependencies = {}
) {
    const deps = {
        getAIConfig,
        validateUserId,
        reserveCredits,
        startProcessing,
        completeGeneration,
        releaseCredits,
        generateAIText,
        startProviderAttempt,
        finishProviderAttempt,
        createStoryRequestIdentity,
        buildConfirmedStoryPrompt,
        validateStoryResponse,
        getContinuationContext,
        findContinuationRequest,
        createContinuationIdentity,
        buildContinuationPrompt,
        validateContinuationResponse,
        ...dependencies
    };

    async function refundFailure(
        userId,
        requestId,
        failureCode
    ) {
        let result;

        try {
            result = await deps.releaseCredits({
                userId,
                requestId,
                failureCode
            });
        } catch {
            throw new StoryGenerationError(
                "AI_SETTLEMENT_RECONCILIATION_REQUIRED",
                requestId
            );
        }

        return {
            requestId,
            status: result.status,
            creditStatus: result.creditStatus,
            failureCode: result.failureCode,
            refundedCredits:
                result.refundedCredits ?? 0
        };
    }

    async function generateStory({
        userId,
        input,
        idempotencyKey
    }) {
        deps.validateUserId(userId);

        const config = deps.getAIConfig();

        if (!config.enabled) {
            throw new StoryGenerationError(
                "AI_GENERATION_DISABLED"
            );
        }

        const identity =
            deps.createStoryRequestIdentity(
                input,
                idempotencyKey
            );

        const builtPrompt =
            deps.buildConfirmedStoryPrompt(
                identity.preferences
            );

        if (
            builtPrompt.operation !==
            identity.operation
        ) {
            throw new StoryGenerationError(
                "AI_OPERATION_MISMATCH"
            );
        }

        return executeGeneration({
            userId,
            config,
            identity,
            builtPrompt
        });
    }

    async function continueStory({
        userId,
        storyId,
        chapterId,
        choiceId,
        idempotencyKey
    }) {
        deps.validateUserId(userId);

        const context =
            await deps.getContinuationContext({
                userId,
                storyId,
                chapterId,
                choiceId
            });

        const identity =
            deps.createContinuationIdentity(
                context,
                idempotencyKey
            );

        // Check stored request identity before free reuse.
        if (context.nextChapterId !== null) {
            await deps.findContinuationRequest({
                userId,
                identity
            });
        }

        // Reuse previously generated chapters.
        if (context.nextChapterId !== null) {
            return {
                requestId: null,
                duplicate: true,
                reused: true,
                storyId: context.storyId,
                chapterId: context.nextChapterId,
                status: "succeeded",
                creditStatus: "not_required",
                chargedCredits: 0
            };
        }

        const config = deps.getAIConfig();

        if (!config.enabled) {
            throw new StoryGenerationError(
                "AI_GENERATION_DISABLED"
            );
        }

        const builtPrompt = {
            operation: identity.operation,
            prompt: deps.buildContinuationPrompt(
                context
            )
        };

        return executeGeneration({
            userId,
            config,
            identity,
            builtPrompt,
            continuation: context
        });
    }

    async function executeGeneration({
        userId,
        config,
        identity,
        builtPrompt,
        continuation = null
    }) {
        const reservation =
            await deps.reserveCredits({
                userId,
                operation: identity.operation,
                idempotencyKey:
                    identity.idempotencyKey,
                requestHash:
                    identity.requestHash
            });

        const requestId = reservation.requestId;

        if (!reservation.created) {
            return {
                requestId,
                duplicate: true,
                status: reservation.status,
                creditStatus:
                    reservation.creditStatus,
                storyId:
                    reservation.storyId ?? null,
                chapterId:
                    reservation.resultChapterId ?? null,
                failureCode:
                    reservation.failureCode ?? null
            };
        }

        let processing;

        try {
            processing =
                await deps.startProcessing({
                    userId,
                    requestId
                });
        } catch (error) {
            if (
                error?.code ===
                "AI_RESERVATION_EXPIRED"
            ) {
                return refundFailure(
                    userId,
                    requestId,
                    "RESERVATION_EXPIRED"
                );
            }

            if (
                error?.code ===
                "AI_USER_INELIGIBLE"
            ) {
                return refundFailure(
                    userId,
                    requestId,
                    "USER_INELIGIBLE"
                );
            }

            throw new StoryGenerationError(
                "AI_PROCESSING_RECONCILIATION_REQUIRED",
                requestId
            );
        }

        if (!processing.started) {
            return {
                requestId,
                duplicate: true,
                status: processing.status,
                creditStatus: "reserved"
            };
        }

        if (continuation) {
            let current;

            try {
                current =
                    await deps.getContinuationContext({
                        userId,
                        storyId: continuation.storyId,
                        chapterId: continuation.chapterId,
                        choiceId: continuation.choiceId
                    });
            } catch (error) {
                if ([
                    "STORY_CHOICE_NOT_FOUND",
                    "STORY_ALREADY_ENDED"
                ].includes(error?.code)) {
                    return refundFailure(
                        userId,
                        requestId,
                        "GENERATION_CANCELLED"
                    );
                }

                throw new StoryGenerationError(
                    "AI_PROCESSING_RECONCILIATION_REQUIRED",
                    requestId
                );
            }

            if (current.nextChapterId !== null) {
                const refunded = await refundFailure(
                    userId,
                    requestId,
                    "GENERATION_CANCELLED"
                );

                return {
                    requestId,
                    duplicate: true,
                    reused: true,
                    storyId: current.storyId,
                    chapterId: current.nextChapterId,
                    status: "succeeded",
                    creditStatus: "released",
                    refundedCredits:
                        refunded.refundedCredits,
                    chargedCredits: 0
                };
            }

            if (
                current.operation !==
                continuation.operation
            ) {
                return refundFailure(
                    userId,
                    requestId,
                    "GENERATION_CANCELLED"
                );
            }
        }

        let generated;

        try {
            generated = await deps.generateAIText(
                builtPrompt.prompt,
                {
                    config,
                    requireLogging: true,

                    beforeAttempt: async metadata => {
                        const attempt =
                            await deps.startProviderAttempt({
                                userId,
                                requestId,
                                attemptNumber:
                                    metadata.attemptNumber,
                                provider: metadata.provider,
                                model: metadata.model
                            });

                        if (attempt?.started !== true) {
                            throw new AIProviderLoggingError(
                                "before",
                                metadata.provider,
                                metadata.attemptNumber
                            );
                        }
                    },

                    afterAttempt: async (
                        metadata,
                        outcome
                    ) => {
                        const attempt =
                            await deps.finishProviderAttempt({
                                userId,
                                requestId,
                                attemptNumber:
                                    metadata.attemptNumber,
                                outcome
                            });

                        if (attempt?.finished !== true) {
                            throw new AIProviderLoggingError(
                                "after",
                                metadata.provider,
                                metadata.attemptNumber
                            );
                        }
                    }
                }
            );
        } catch (error) {
            if (
                error instanceof AIProviderLoggingError ||
                error?.code ===
                    "AI_PROVIDER_LOGGING_RECONCILIATION_REQUIRED"
            ) {
                // Preserve the reservation.
                // Do not blindly retry or refund.
                throw new StoryGenerationError(
                    "AI_PROVIDER_LOGGING_RECONCILIATION_REQUIRED",
                    requestId
                );
            }

            return refundFailure(
                userId,
                requestId,
                mapProviderFailure(error)
            );
        }

        let story;

        try {
            story = continuation
                ? deps.validateContinuationResponse(
                    generated.text,
                    continuation.shouldEnd
                )
                : deps.validateStoryResponse(
                    generated.text,
                    identity.preferences
                );
        } catch {
            return refundFailure(
                userId,
                requestId,
                "INVALID_AI_RESPONSE"
            );
        }

        let settlement;

        try {
            settlement =
                await deps.completeGeneration({
                    userId,
                    requestId,
                    story: continuation ? story : {
                        ...story,
                        genre: identity.preferences.genre,
                        mood: identity.preferences.mood
                    },
                    ...(continuation ? { continuation } : {})
                });
        } catch (error) {
            if (
                error?.code ===
                "AI_RESERVATION_EXPIRED"
            ) {
                return refundFailure(
                    userId,
                    requestId,
                    "RESERVATION_EXPIRED"
                );
            }

            if (
                error?.code ===
                "AI_USER_INELIGIBLE"
            ) {
                return refundFailure(
                    userId,
                    requestId,
                    "USER_INELIGIBLE"
                );
            }

            throw new StoryGenerationError(
                "AI_SETTLEMENT_RECONCILIATION_REQUIRED",
                requestId
            );
        }

        return {
            requestId,
            duplicate: !settlement.completed,
            storyId: settlement.storyId,
            chapterId: settlement.chapterId,
            status: settlement.status,
            creditStatus: settlement.creditStatus,
            chargedCredits:
                settlement.chargedCredits ?? 0
        };
    }

    return Object.freeze({ generateStory, continueStory });
}

const defaultService =
    createStoryGenerationService();

module.exports = {
    StoryGenerationError,
    mapProviderFailure,
    createStoryGenerationService,
    generateStory:
        defaultService.generateStory,
    continueStory: defaultService.continueStory
};
