"use strict";

const pool = require("../config/db");

const {
    validateUserId
} = require("./aiCreditTransactionModel");

class StoryContinuationError extends Error {
    constructor(code) {
        super(code);
        this.name = "StoryContinuationError";
        this.code = code;
    }
}

async function getContinuationContext({
    userId,
    storyId,
    chapterId,
    choiceId
}) {
    for (const id of [
        userId, storyId, chapterId, choiceId
    ]) {
        validateUserId(id);
    }

    const [rows] = await pool.execute(`
        SELECT
            CAST(s.id AS CHAR) AS storyId,
            s.title AS storyTitle,
            s.language,
            s.story_length AS length,
            st.max_chapters AS maxChapters,
            CAST(c.id AS CHAR) AS chapterId,
            c.chapter_number AS chapterNumber,
            c.title AS chapterTitle,
            c.content,
            c.context_summary AS contextSummary,
            c.is_ending AS isEnding,
            CAST(ch.id AS CHAR) AS choiceId,
            ch.choice_text AS choiceText,
            CAST(ch.next_chapter_id AS CHAR)
                AS nextChapterId
        FROM ai_stories s
        JOIN story_settings st
            ON st.story_id = s.id
        JOIN story_chapters c
            ON c.story_id = s.id
        JOIN story_choices ch
            ON ch.story_id = s.id
            AND ch.chapter_id = c.id
        JOIN users u
            ON u.id = s.user_id
        WHERE s.id = ?
            AND s.user_id = ?
            AND c.id = ?
            AND ch.id = ?
            AND s.story_type = 'interactive'
            AND s.status = 'active'
            AND u.status = 'active'
            AND u.email_verified_at IS NOT NULL
    `, [
        storyId,
        userId,
        chapterId,
        choiceId
    ]);

    if (rows.length !== 1) {
        throw new StoryContinuationError(
            "STORY_CHOICE_NOT_FOUND"
        );
    }

    const context = rows[0];

    if (
        Number(context.isEnding) === 1 ||
        context.chapterNumber >= context.maxChapters
    ) {
        throw new StoryContinuationError(
            "STORY_ALREADY_ENDED"
        );
    }

    const nextChapterNumber =
        context.chapterNumber + 1;

    const shouldEnd =
        nextChapterNumber >= context.maxChapters;

    return Object.freeze({
        ...context,
        nextChapterNumber,
        shouldEnd,
        operation: shouldEnd
            ? "generate_ending"
            : "continue_chapter"
    });
}

module.exports = {
    StoryContinuationError,
    getContinuationContext
};

async function findContinuationRequest({
    userId,
    identity
}) {
    validateUserId(userId);

    const [rows] = await pool.execute(`
        SELECT
            CAST(id AS CHAR) AS requestId,
            request_hash,
            operation,
            status,
            credit_status AS creditStatus,
            CAST(story_id AS CHAR) AS storyId,
            CAST(result_chapter_id AS CHAR) AS chapterId,
            failure_code AS failureCode
        FROM ai_generation_requests
        WHERE user_id = ?
          AND idempotency_key = ?
    `, [userId, identity.idempotencyKey]);

    if (rows.length === 0) {
        return null;
    }

    const existing = rows[0];

    if (
        existing.request_hash !== identity.requestHash ||
        existing.operation !== identity.operation
    ) {
        throw new StoryContinuationError(
            "AI_IDEMPOTENCY_CONFLICT"
        );
    }

    return existing;
}

module.exports.findContinuationRequest =
    findContinuationRequest;

