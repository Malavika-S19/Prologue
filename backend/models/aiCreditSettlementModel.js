"use strict";

const pool = require("../config/db");

const {
    AICreditError,
    getCreditCost,
    getAvailableCredits
} = require("../services/ai/aiCreditRules");

const {
    validateUserId
} = require("./aiCreditTransactionModel");

const FAILURE_CODES = new Set([
    "PROVIDER_FAILED",
    "PROVIDER_TIMEOUT",
    "RATE_LIMITED",
    "SAFETY_REFUSAL",
    "INVALID_AI_RESPONSE",
    "STORY_SAVE_FAILED",
    "RESERVATION_EXPIRED",
    "USER_INELIGIBLE",
    "GENERATION_CANCELLED"
]);

async function withLockedRequest(
    userId,
    requestId,
    action
) {
    validateUserId(userId);
    validateUserId(requestId);

    for (let attempt = 1; attempt <= 3; attempt++) {
        const connection = await pool.getConnection();

        let started = false;
        let discard = false;
        let retry = false;

        try {
            await connection.query(
                "SET SESSION time_zone = '+00:00'"
            );

            await connection.query(
                "SET TRANSACTION ISOLATION LEVEL READ COMMITTED"
            );

            await connection.beginTransaction();
            started = true;

            // Always lock the user first.
            const [users] = await connection.execute(`
                SELECT id, status, email_verified_at
                FROM users
                WHERE id = CAST(? AS UNSIGNED)
                FOR UPDATE
            `, [userId]);

            if (users.length !== 1) {
                throw new AICreditError(
                    "AI_USER_NOT_FOUND"
                );
            }

            const [requests] = await connection.execute(`
                SELECT
                    CAST(id AS CHAR) AS id,
                    CAST(daily_usage_id AS CHAR)
                        AS daily_usage_id,
                    DATE_FORMAT(
                        usage_date, '%Y-%m-%d'
                    ) AS usage_date,
                    operation,
                    credit_cost,
                    status,
                    credit_status,
                    failure_code,
                    started_at,
                    reservation_expires_at
                FROM ai_generation_requests
                WHERE id = CAST(? AS UNSIGNED) AND user_id = CAST(? AS UNSIGNED)
                FOR UPDATE
            `, [requestId, userId]);

            if (requests.length !== 1) {
                throw new AICreditError(
                    "AI_REQUEST_NOT_FOUND"
                );
            }

            const request = requests[0];

            if (
                request.credit_cost !==
                getCreditCost(request.operation)
            ) {
                throw new AICreditError(
                    "INVALID_CREDIT_COST"
                );
            }

            const [clock] = await connection.query(`
                SELECT UTC_TIMESTAMP() AS db_utc_now
            `);

            const result = await action({
                connection,
                user: users[0],
                request,
                now: clock[0].db_utc_now
            });

            await connection.commit();
            started = false;

            return result;

        } catch (error) {
            if (started) {
                try {
                    await connection.rollback();
                } catch {
                    discard = true;
                    connection.destroy();
                }
            }

            retry =
                error.code === "ER_LOCK_DEADLOCK" &&
                error.errno === 1213 &&
                attempt < 3;

            if (!retry) {
                throw error;
            }

        } finally {
            if (!discard) {
                connection.release();
            }
        }

        if (retry) {
            await new Promise(resolve =>
                setTimeout(
                    resolve,
                    25 * attempt +
                    Math.floor(Math.random() * 25)
                )
            );
        }
    }
}

function assertEligibleUser(user) {
    if (
        user.status !== "active" ||
        !user.email_verified_at
    ) {
        throw new AICreditError(
            "AI_USER_INELIGIBLE"
        );
    }
}

function assertNotExpired(request, now) {
    if (
        request.reservation_expires_at.getTime()
        <= now.getTime()
    ) {
        throw new AICreditError(
            "AI_RESERVATION_EXPIRED"
        );
    }
}

async function startProcessing({
    userId,
    requestId
}) {
    return withLockedRequest(
        userId,
        requestId,
        async ({
            connection,
            user,
            request,
            now
        }) => {
            assertEligibleUser(user);

            if (request.status === "processing") {
                assertNotExpired(request, now);

                return {
                    started: false,
                    requestId,
                    status: "processing"
                };
            }

            if (
                request.status !== "reserved" ||
                request.credit_status !== "reserved"
            ) {
                throw new AICreditError(
                    "INVALID_REQUEST_STATE"
                );
            }

            assertNotExpired(request, now);

            const [updated] = await connection.execute(`
                UPDATE ai_generation_requests
                SET status = 'processing',
                    started_at = ?
                WHERE id = CAST(? AS UNSIGNED)
                  AND user_id = CAST(? AS UNSIGNED)
                  AND status = 'reserved'
                  AND credit_status = 'reserved'
                  AND reservation_expires_at > ?
            `, [
                now,
                requestId,
                userId,
                now
            ]);

            if (updated.affectedRows !== 1) {
                throw new AICreditError(
                    "AI_PROCESSING_START_FAILED"
                );
            }

            return {
                started: true,
                requestId,
                status: "processing"
            };
        }
    );
}

async function releaseCredits({
    userId,
    requestId,
    failureCode,
    cancelled = false
}) {
    if (!FAILURE_CODES.has(failureCode)) {
        throw new AICreditError(
            "INVALID_FAILURE_CODE"
        );
    }

    if (typeof cancelled !== "boolean") {
        throw new AICreditError(
            "INVALID_REQUEST_STATE"
        );
    }

    return withLockedRequest(
        userId,
        requestId,
        async ({
            connection,
            request,
            now
        }) => {
            if (
                request.status === "succeeded" ||
                request.credit_status === "charged"
            ) {
                throw new AICreditError(
                    "AI_REQUEST_ALREADY_CHARGED"
                );
            }

            if (
                request.credit_status === "released"
            ) {
                return {
                    released: false,
                    requestId,
                    status: request.status,
                    creditStatus: "released",
                    failureCode: request.failure_code
                };
            }

            if (
                !["reserved", "processing"]
                    .includes(request.status) ||
                request.credit_status !== "reserved"
            ) {
                throw new AICreditError(
                    "INVALID_REQUEST_STATE"
                );
            }

            if (
                failureCode === "RESERVATION_EXPIRED"
            ) {
                if (
                    request.reservation_expires_at.getTime()
                    > now.getTime()
                ) {
                    throw new AICreditError(
                        "AI_RESERVATION_NOT_EXPIRED"
                    );
                }
            }

            // Refund the original usage date.
            const [usageRows] = await connection.execute(`
                SELECT
                    credit_limit,
                    used_credits,
                    reserved_credits
                FROM ai_daily_usage
                WHERE id = CAST(? AS UNSIGNED)
                  AND user_id = CAST(? AS UNSIGNED)
                  AND usage_date = ?
                FOR UPDATE
            `, [
                request.daily_usage_id,
                userId,
                request.usage_date
            ]);

            if (usageRows.length !== 1) {
                throw new AICreditError(
                    "AI_DAILY_USAGE_NOT_FOUND"
                );
            }

            const usage = usageRows[0];

            getAvailableCredits(usage);

            if (
                usage.reserved_credits <
                request.credit_cost
            ) {
                throw new AICreditError(
                    "INVALID_CREDIT_BALANCE"
                );
            }

            const [updated] = await connection.execute(`
                UPDATE ai_daily_usage
                SET reserved_credits =
                    reserved_credits - ?
                WHERE id = CAST(? AS UNSIGNED)
                  AND user_id = CAST(? AS UNSIGNED)
                  AND usage_date = ?
                  AND reserved_credits >= ?
            `, [
                request.credit_cost,
                request.daily_usage_id,
                userId,
                request.usage_date,
                request.credit_cost
            ]);

            if (updated.affectedRows !== 1) {
                throw new AICreditError(
                    "AI_CREDIT_RELEASE_FAILED"
                );
            }

            const finalStatus =
                cancelled ? "cancelled" : "failed";

            const [settled] = await connection.execute(`
                UPDATE ai_generation_requests
                SET status = ?,
                    credit_status = 'released',
                    failure_code = ?,
                    completed_at = ?
                WHERE id = CAST(? AS UNSIGNED)
                  AND user_id = CAST(? AS UNSIGNED)
                  AND status IN (
                      'reserved', 'processing'
                  )
                  AND credit_status = 'reserved'
            `, [
                finalStatus,
                failureCode,
                now,
                requestId,
                userId
            ]);

            if (settled.affectedRows !== 1) {
                throw new AICreditError(
                    "AI_REQUEST_SETTLEMENT_FAILED"
                );
            }

            return {
                released: true,
                requestId,
                status: finalStatus,
                creditStatus: "released",
                refundedCredits: request.credit_cost,
                usageDate: request.usage_date,
                failureCode
            };
        }
    );
}

function validateStoryText(value, maxLength) {
    if (
        typeof value !== "string" ||
        !value.trim() ||
        value.length > maxLength
    ) {
        throw new AICreditError("INVALID_STORY_DATA");
    }

    return value.trim();
}

function validateGeneratedStory(story, operation) {
    if (
        !story ||
        typeof story !== "object" ||
        Array.isArray(story)
    ) {
        throw new AICreditError("INVALID_STORY_DATA");
    }

    const normalLengths = {
        normal_short: "short",
        normal_medium: "medium",
        normal_long: "long"
    };

    const interactive = operation === "interactive_start";

    if (
        !interactive &&
        !Object.hasOwn(normalLengths, operation)
    ) {
        throw new AICreditError(
            "UNSUPPORTED_SETTLEMENT_OPERATION"
        );
    }

    const length = interactive
        ? story.length
        : normalLengths[operation];

    if (!["short", "medium", "long"].includes(length)) {
        throw new AICreditError("INVALID_STORY_DATA");
    }

    const choices = story.choices ?? [];

    if (
        !Array.isArray(choices) ||
        (interactive && choices.length !== 3) ||
        (!interactive && choices.length !== 0)
    ) {
        throw new AICreditError("INVALID_STORY_CHOICES");
    }

    const cleanChoices = choices.map(choice =>
        validateStoryText(choice, 1000)
    );

    if (
        new Set(
            cleanChoices.map(choice => choice.toLowerCase())
        ).size !== cleanChoices.length
    ) {
        throw new AICreditError("INVALID_STORY_CHOICES");
    }

    const language = story.language ?? "en";

    if (
        typeof language !== "string" ||
        !/^[a-zA-Z]{2,8}(-[a-zA-Z0-9]{1,8})*$/
            .test(language) ||
        language.length > 20
    ) {
        throw new AICreditError("INVALID_STORY_DATA");
    }

    const { GENRES, MOODS } = require("../services/ai/storyGenerationRules");

    const genre = story.genre ?? null;
    const mood = story.mood ?? null;

    if (
        (genre !== null && !GENRES.includes(genre)) ||
        (mood !== null && !MOODS.includes(mood))
    ) {
        throw new AICreditError("INVALID_STORY_DATA");
    }

    const chapterLimits = {
        short: 3,
        medium: 6,
        long: 10
    };

    return {
        title: validateStoryText(story.title, 200),
        description: validateStoryText(
            story.description, 5000
        ),
        chapterTitle: validateStoryText(
            story.chapterTitle, 200
        ),
        content: validateStoryText(
            story.content, 50000
        ),
        contextSummary: validateStoryText(
            story.contextSummary, 5000
        ),
        language,
        length,
        storyType: interactive
            ? "interactive"
            : "normal",
        maxChapters: interactive
            ? chapterLimits[length]
            : 1,
        isEnding: !interactive,
        genre,
        mood,
        choices: cleanChoices
    };
}

async function getLastInsertId(connection) {
    const [rows] = await connection.query(`
        SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id
    `);

    return validateUserId(rows[0].id);
}

async function saveContinuation(
    connection,
    userId,
    request,
    continuation,
    story
) {
    if (!continuation || !story) {
        throw new AICreditError(
            "INVALID_CONTINUATION_DATA"
        );
    }

    const {
        storyId,
        chapterId,
        choiceId
    } = continuation;

    for (const id of [
        storyId, chapterId, choiceId
    ]) {
        validateUserId(id);
    }

    const [rows] = await connection.execute(`
        SELECT
            c.chapter_number,
            c.is_ending,
            st.max_chapters,
            ch.next_chapter_id
        FROM ai_stories s
        JOIN story_settings st
            ON st.story_id = s.id
        JOIN story_chapters c
            ON c.story_id = s.id
        JOIN story_choices ch
            ON ch.story_id = s.id
            AND ch.chapter_id = c.id
        WHERE s.id = CAST(? AS UNSIGNED)
            AND s.user_id = CAST(? AS UNSIGNED)
            AND c.id = CAST(? AS UNSIGNED)
            AND ch.id = CAST(? AS UNSIGNED)
            AND s.story_type = 'interactive'
            AND s.status = 'active'
        FOR UPDATE
    `, [
        storyId,
        userId,
        chapterId,
        choiceId
    ]);

    if (rows.length !== 1) {
        throw new AICreditError(
            "STORY_CHOICE_NOT_FOUND"
        );
    }

    const context = rows[0];

    if (context.next_chapter_id !== null) {
        throw new AICreditError(
            "STORY_CHOICE_ALREADY_GENERATED"
        );
    }

    if (
        Number(context.is_ending) === 1 ||
        context.chapter_number >= context.max_chapters
    ) {
        throw new AICreditError(
            "STORY_ALREADY_ENDED"
        );
    }

    const nextNumber =
        context.chapter_number + 1;

    const shouldEnd =
        nextNumber >= context.max_chapters;

    const expectedOperation = shouldEnd
        ? "generate_ending"
        : "continue_chapter";

    if (
        request.operation !== expectedOperation ||
        story.isEnding !== shouldEnd ||
        !Array.isArray(story.choices) ||
        story.choices.length !== (shouldEnd ? 0 : 3)
    ) {
        throw new AICreditError(
            "INVALID_CONTINUATION_DATA"
        );
    }

    const {
        createContinuationIdentity
    } = require(
        "../services/ai/storyContinuationPrompt"
    );

    const [identities] = await connection.execute(`
        SELECT idempotency_key, request_hash
        FROM ai_generation_requests
        WHERE id = CAST(? AS UNSIGNED)
            AND user_id = CAST(? AS UNSIGNED)
    `, [request.id, userId]);

    const identity = createContinuationIdentity({
        storyId,
        chapterId,
        choiceId,
        operation: expectedOperation
    }, identities[0].idempotency_key);

    if (
        identity.requestHash !==
        identities[0].request_hash
    ) {
        throw new AICreditError(
            "INVALID_CONTINUATION_IDENTITY"
        );
    }

    const {
        validateContinuationResponse
    } = require(
        "../services/ai/storyContinuationValidator"
    );

    const data = validateContinuationResponse(
        JSON.stringify({
            chapterTitle: story.chapterTitle,
            content: story.content,
            contextSummary: story.contextSummary,
            choices: story.choices
        }),
        shouldEnd
    );

    await connection.execute(`
        INSERT INTO story_chapters (
            story_id,
            parent_chapter_id,
            chapter_number,
            title,
            content,
            context_summary,
            is_ending
        )
        VALUES (?, ?, ?, ?, ?, ?, ?)
    `, [
        storyId,
        chapterId,
        nextNumber,
        data.chapterTitle,
        data.content,
        data.contextSummary,
        shouldEnd ? 1 : 0
    ]);

    const newChapterId =
        await getLastInsertId(connection);

    const [linked] = await connection.execute(`
        UPDATE story_choices
        SET next_chapter_id = ?
        WHERE id = CAST(? AS UNSIGNED)
            AND story_id = CAST(? AS UNSIGNED)
            AND chapter_id = CAST(? AS UNSIGNED)
            AND next_chapter_id IS NULL
    `, [
        newChapterId,
        choiceId,
        storyId,
        chapterId
    ]);

    if (linked.affectedRows !== 1) {
        throw new AICreditError(
            "STORY_CHOICE_LINK_FAILED"
        );
    }

    for (
        let index = 0;
        index < data.choices.length;
        index++
    ) {
        await connection.execute(`
            INSERT INTO story_choices (
                story_id,
                chapter_id,
                choice_type,
                choice_text,
                display_order
            )
            VALUES (?, ?, 'ai_generated', ?, ?)
        `, [
            storyId,
            newChapterId,
            data.choices[index],
            index + 1
        ]);
    }

    await connection.execute(`
        UPDATE ai_stories
        SET updated_at = CURRENT_TIMESTAMP
        WHERE id = CAST(? AS UNSIGNED) AND user_id = CAST(? AS UNSIGNED)
    `, [storyId, userId]);

    return {
        storyId,
        chapterId: newChapterId
    };
}

async function completeGeneration({
    userId,
    requestId,
    story, continuation
}) {
    return withLockedRequest(
        userId,
        requestId,
        async ({
            connection,
            user,
            request,
            now
        }) => {
            assertEligibleUser(user);

            // Return the original result on a successful replay.
            if (
                request.status === "succeeded" &&
                request.credit_status === "charged"
            ) {
                const [rows] = await connection.execute(`
                    SELECT
                        CAST(story_id AS CHAR) AS story_id,
                        CAST(result_chapter_id AS CHAR)
                            AS chapter_id
                    FROM ai_generation_requests
                    WHERE id = CAST(? AS UNSIGNED) AND user_id = CAST(? AS UNSIGNED)
                `, [requestId, userId]);

                return {
                    completed: false,
                    requestId,
                    storyId: rows[0].story_id,
                    chapterId: rows[0].chapter_id,
                    status: "succeeded",
                    creditStatus: "charged"
                };
            }

            if (
                request.status !== "processing" ||
                request.credit_status !== "reserved"
            ) {
                throw new AICreditError(
                    "INVALID_REQUEST_STATE"
                );
            }

            assertNotExpired(request, now);

            const isContinuation = [
                "continue_chapter",
                "generate_ending"
            ].includes(request.operation);

            const data = isContinuation
                ? null
                : validateGeneratedStory(
                    story,
                    request.operation
                );

            const [usageRows] = await connection.execute(`
                SELECT
                    credit_limit,
                    used_credits,
                    reserved_credits
                FROM ai_daily_usage
                WHERE id = CAST(? AS UNSIGNED)
                  AND user_id = CAST(? AS UNSIGNED)
                  AND usage_date = ?
                FOR UPDATE
            `, [
                request.daily_usage_id,
                userId,
                request.usage_date
            ]);

            if (usageRows.length !== 1) {
                throw new AICreditError(
                    "AI_DAILY_USAGE_NOT_FOUND"
                );
            }

            const usage = usageRows[0];

            getAvailableCredits(usage);

            if (
                usage.reserved_credits <
                request.credit_cost
            ) {
                throw new AICreditError(
                    "INVALID_CREDIT_BALANCE"
                );
            }

            let storyId;
            let chapterId;

            if (isContinuation) {
                const saved = await saveContinuation(
                    connection,
                    userId,
                    request,
                    continuation,
                    story
                );

                storyId = saved.storyId;
                chapterId = saved.chapterId;
            } else {

// Save the story privately.
            await connection.execute(`
                INSERT INTO ai_stories (
                    user_id,
                    title,
                    description,
                    story_type,
                    language,
                    story_length,
                    genre,
                    mood,
                    visibility,
                    status
                )
                VALUES (
                    ?, ?, ?, ?, ?, ?, ?, ?,
                    'private', 'active'
                )
            `, [
                userId,
                data.title,
                data.description,
                data.storyType,
                data.language,
                data.length,
                data.genre,
                data.mood
            ]);

            storyId =
                await getLastInsertId(connection);

            await connection.execute(`
                INSERT INTO story_settings (
                    story_id,
                    max_chapters
                )
                VALUES (?, ?)
            `, [
                storyId,
                data.maxChapters
            ]);

            await connection.execute(`
                INSERT INTO story_chapters (
                    story_id,
                    parent_chapter_id,
                    chapter_number,
                    title,
                    content,
                    context_summary,
                    is_ending
                )
                VALUES (?, NULL, 1, ?, ?, ?, ?)
            `, [
                storyId,
                data.chapterTitle,
                data.content,
                data.contextSummary,
                data.isEnding ? 1 : 0
            ]);

            chapterId =
                await getLastInsertId(connection);

            for (
                let index = 0;
                index < data.choices.length;
                index++
            ) {
                await connection.execute(`
                    INSERT INTO story_choices (
                        story_id,
                        chapter_id,
                        choice_type,
                        choice_text,
                        display_order
                    )
                    VALUES (
                        ?, ?, 'ai_generated', ?, ?
                    )
                `, [
                    storyId,
                    chapterId,
                    data.choices[index],
                    index + 1
                ]);
            }

            
            }

            // Move reserved credits into used credits.
            const [charged] = await connection.execute(`
                UPDATE ai_daily_usage
                SET reserved_credits =
                        reserved_credits - ?,
                    used_credits =
                        used_credits + ?
                WHERE id = CAST(? AS UNSIGNED)
                  AND user_id = CAST(? AS UNSIGNED)
                  AND usage_date = ?
                  AND reserved_credits >= ?
            `, [
                request.credit_cost,
                request.credit_cost,
                request.daily_usage_id,
                userId,
                request.usage_date,
                request.credit_cost
            ]);

            if (charged.affectedRows !== 1) {
                throw new AICreditError(
                    "AI_CREDIT_CHARGE_FAILED"
                );
            }

            // Recheck expiry before final settlement.
            const [settled] = await connection.execute(`
                UPDATE ai_generation_requests
                SET story_id = CAST(? AS UNSIGNED),
                    result_chapter_id = CAST(? AS UNSIGNED),
                    status = 'succeeded',
                    credit_status = 'charged',
                    completed_at = UTC_TIMESTAMP(),
                    failure_code = NULL
                WHERE id = CAST(? AS UNSIGNED)
                  AND user_id = CAST(? AS UNSIGNED)
                  AND status = 'processing'
                  AND credit_status = 'reserved'
                  AND reservation_expires_at >
                      UTC_TIMESTAMP()
            `, [
                storyId,
                chapterId,
                requestId,
                userId
            ]);

            if (settled.affectedRows !== 1) {
                throw new AICreditError(
                    "AI_REQUEST_SETTLEMENT_FAILED"
                );
            }

            return {
                completed: true,
                requestId,
                storyId,
                chapterId,
                status: "succeeded",
                creditStatus: "charged",
                chargedCredits: request.credit_cost,
                usageDate: request.usage_date
            };
        }
    );
}

module.exports = {
    completeGeneration,
    startProcessing,
    releaseCredits
};
