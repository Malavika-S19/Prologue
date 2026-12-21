"use strict";

const pool = require("../config/db");

const {
    validateUserId
} = require("./aiCreditTransactionModel");

const {
    DAILY_CREDIT_LIMIT,
    getUsageDate,
    getAvailableCredits
} = require("../services/ai/aiCreditRules");

async function getCredits(userId) {
    validateUserId(userId);

    const [clock] = await pool.query(`
        SELECT UTC_TIMESTAMP() AS now
    `);

    const usageDate = getUsageDate(clock[0].now);

    const [rows] = await pool.execute(`
        SELECT
            credit_limit,
            used_credits,
            reserved_credits
        FROM ai_daily_usage
        WHERE user_id = ?
          AND usage_date = ?
    `, [userId, usageDate]);

    const usage = rows[0] || {
        credit_limit: DAILY_CREDIT_LIMIT,
        used_credits: 0,
        reserved_credits: 0
    };

    return {
        usageDate,
        creditLimit: usage.credit_limit,
        usedCredits: usage.used_credits,
        reservedCredits: usage.reserved_credits,
        availableCredits: getAvailableCredits(usage)
    };
}

async function getRequestStatus(userId, requestId) {
    validateUserId(userId);
    validateUserId(requestId);

    const [rows] = await pool.execute(`
        SELECT
            CAST(id AS CHAR) AS requestId,
            operation,
            status,
            credit_status AS creditStatus,
            credit_cost AS creditCost,
            failure_code AS failureCode,
            CAST(story_id AS CHAR) AS storyId,
            CAST(result_chapter_id AS CHAR) AS chapterId,
            reservation_expires_at AS expiresAt,
            completed_at AS completedAt
        FROM ai_generation_requests
        WHERE id = ?
          AND user_id = ?
    `, [requestId, userId]);

    return rows[0] || null;
}

async function listStories(userId, page = 1) {
    validateUserId(userId);

    const limit = 20;
    const offset = (page - 1) * limit;

    const [rows] = await pool.execute(`
        SELECT
            CAST(s.id AS CHAR) AS storyId,
            s.title,
            s.description,
            s.story_type AS storyType,
            s.language,
            s.story_length AS length,
            s.genre,
            s.mood,
            s.visibility,
            s.created_at AS createdAt,
            s.updated_at AS updatedAt,
            CAST(c.id AS CHAR) AS rootChapterId
        FROM ai_stories s
        JOIN story_chapters c
          ON c.story_id = s.id
         AND c.parent_chapter_id IS NULL
        WHERE s.user_id = ?
          AND s.status = 'active'
        ORDER BY s.updated_at DESC, s.id DESC
        LIMIT ? OFFSET ?
    `, [userId, limit + 1, offset]);

    return {
        page,
        pageSize: limit,
        hasMore: rows.length > limit,
        stories: rows.slice(0, limit)
    };
}

async function getStory(userId, storyId) {
    validateUserId(userId);
    validateUserId(storyId);

    const [rows] = await pool.execute(`
        SELECT
            CAST(s.id AS CHAR) AS storyId,
            s.title,
            s.description,
            s.story_type AS storyType,
            s.language,
            s.story_length AS length,
            s.genre,
            s.mood,
            s.visibility,
            st.max_chapters AS maxChapters,
            CAST(c.id AS CHAR) AS rootChapterId,
            s.created_at AS createdAt,
            s.updated_at AS updatedAt
        FROM ai_stories s
        JOIN story_settings st
          ON st.story_id = s.id
        JOIN story_chapters c
          ON c.story_id = s.id
         AND c.parent_chapter_id IS NULL
        WHERE s.id = ?
          AND s.user_id = ?
          AND s.status = 'active'
    `, [storyId, userId]);

    return rows[0] || null;
}

async function getChapter(userId, storyId, chapterId) {
    validateUserId(userId);
    validateUserId(storyId);
    validateUserId(chapterId);

    const [rows] = await pool.execute(`
        SELECT
            CAST(c.id AS CHAR) AS chapterId,
            CAST(c.story_id AS CHAR) AS storyId,
            CAST(c.parent_chapter_id AS CHAR)
                AS parentChapterId,
            c.chapter_number AS chapterNumber,
            c.title,
            c.content,
            c.is_ending AS isEnding
        FROM story_chapters c
        JOIN ai_stories s
          ON s.id = c.story_id
        WHERE c.id = ?
          AND s.id = ?
          AND s.user_id = ?
          AND s.status = 'active'
    `, [chapterId, storyId, userId]);

    if (rows.length !== 1) {
        return null;
    }

    const [choices] = await pool.execute(`
        SELECT
            CAST(ch.id AS CHAR) AS choiceId,
            ch.choice_text AS choiceText,
            CAST(ch.next_chapter_id AS CHAR)
                AS nextChapterId,
            ch.display_order AS displayOrder
        FROM story_choices ch
        JOIN ai_stories s
          ON s.id = ch.story_id
        WHERE ch.story_id = ?
          AND ch.chapter_id = ?
          AND s.user_id = ?
          AND s.status = 'active'
        ORDER BY ch.display_order, ch.id
    `, [storyId, chapterId, userId]);

    return {
        ...rows[0],
        isEnding: Boolean(rows[0].isEnding),
        choices
    };
}

module.exports = {
    getCredits,
    getRequestStatus,
    listStories,
    getStory,
    getChapter
};
