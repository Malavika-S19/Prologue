"use strict";

const pool = require("../config/db");

const {
    validateReviewFilters
} = require("../validators/storyReviewValidator");

const {
    checkIds,
    fail
} = require("./storyBookmarkModel");

const PAGE_SIZE = 20;

const SORT_OPTIONS = Object.freeze({
    newest: "r.created_at DESC, r.id DESC",
    oldest: "r.created_at ASC, r.id ASC",
    highest: "r.rating DESC, r.id DESC",
    lowest: "r.rating ASC, r.id DESC"
});

async function ensureStoryAccess(userId, storyId) {
    checkIds(userId, storyId);

    const [rows] = await pool.execute(`
        SELECT s.id
        FROM ai_stories s
        JOIN users author
          ON author.id = s.user_id
        LEFT JOIN story_publications pub
          ON pub.story_id = s.id
         AND pub.status = 'published'
        LEFT JOIN story_publication_details pd
          ON pd.publication_id = pub.id
        WHERE s.id = ?
          AND (
        s.user_id = ?
        OR (
            s.visibility = 'public'
            AND author.status = 'active'
            AND author.email_verified_at IS NOT NULL
            AND pd.publication_id IS NOT NULL
        )
    )
          AND s.status = 'active'
    `, [storyId, userId]);

    if (!rows.length) {
        fail("LIBRARY_STORY_NOT_FOUND");
    }
}

function checkFilters(query) {
    const filters = validateReviewFilters(query);

    if (!filters) {
        fail("INVALID_REVIEW_INPUT");
    }

    return filters;
}

function formatReview(row) {
    return {
        ...row,
        rating: Number(row.rating),
        containsSpoilers: Number(row.containsSpoilers) === 1,
        spoilerHidden: Number(row.spoilerHidden) === 1
    };
}

async function getRatingSummary(userId, storyId) {
    await ensureStoryAccess(userId, storyId);

    const [rows] = await pool.execute(`
        SELECT
            ROUND(AVG(r.rating), 2) AS averageRating,
            COUNT(r.id) AS ratingCount,
            COUNT(r.review_text) AS reviewCount,
            COALESCE(SUM(r.rating = 1), 0) AS oneStar,
            COALESCE(SUM(r.rating = 2), 0) AS twoStars,
            COALESCE(SUM(r.rating = 3), 0) AS threeStars,
            COALESCE(SUM(r.rating = 4), 0) AS fourStars,
            COALESCE(SUM(r.rating = 5), 0) AS fiveStars
        FROM story_reviews r
        JOIN ai_stories s ON s.id = r.story_id
        JOIN users author
          ON author.id = s.user_id
        LEFT JOIN story_publications pub
          ON pub.story_id = s.id
         AND pub.status = 'published'
        LEFT JOIN story_publication_details pd
          ON pd.publication_id = pub.id
        WHERE r.story_id = ?
          AND (
        s.user_id = ?
        OR (
            s.visibility = 'public'
            AND author.status = 'active'
            AND author.email_verified_at IS NOT NULL
            AND pd.publication_id IS NOT NULL
        )
    )
          AND s.status = 'active'
          AND r.status = 'active'
          AND (
              r.user_id <> s.user_id
              OR r.user_id = ?
          )
    `, [storyId, userId, userId]);

    const row = rows[0];

    return {
        storyId,
        averageRating: row.averageRating === null
            ? null
            : Number(row.averageRating),
        ratingCount: Number(row.ratingCount),
        reviewCount: Number(row.reviewCount),
        distribution: {
            1: Number(row.oneStar),
            2: Number(row.twoStars),
            3: Number(row.threeStars),
            4: Number(row.fourStars),
            5: Number(row.fiveStars)
        }
    };
}

async function listReviews(
    userId, storyId, query = {}
) {
    await ensureStoryAccess(userId, storyId);

    const filters = checkFilters(query);

    const includeSpoilers =
        filters.spoilers === "include";

    const orderBy = SORT_OPTIONS[filters.sort];

    const [rows] = await pool.execute(`
        SELECT
            CAST(r.id AS CHAR) AS reviewId,
            CAST(r.story_id AS CHAR) AS storyId,
            r.rating,
            CASE
                WHEN r.contains_spoilers = TRUE
                 AND ? = FALSE
                THEN NULL
                ELSE r.review_text
            END AS reviewText,
            r.contains_spoilers AS containsSpoilers,
            (
                r.contains_spoilers = TRUE
                AND ? = FALSE
            ) AS spoilerHidden,
            r.created_at AS createdAt,
            r.updated_at AS updatedAt
        FROM story_reviews r
        JOIN ai_stories s ON s.id = r.story_id
        JOIN users author
          ON author.id = s.user_id
        LEFT JOIN story_publications pub
          ON pub.story_id = s.id
         AND pub.status = 'published'
        LEFT JOIN story_publication_details pd
          ON pd.publication_id = pub.id
        WHERE r.story_id = ?
          AND (
        s.user_id = ?
        OR (
            s.visibility = 'public'
            AND author.status = 'active'
            AND author.email_verified_at IS NOT NULL
            AND pd.publication_id IS NOT NULL
        )
    )
          AND s.status = 'active'
          AND r.status = 'active'
          AND (
              r.user_id <> s.user_id
              OR r.user_id = ?
          )
          AND (? IS NULL OR r.rating = ?)
        ORDER BY ${orderBy}
        LIMIT ? OFFSET ?
    `, [
        includeSpoilers,
        includeSpoilers,
        storyId,
        userId,
        userId,
        filters.rating,
        filters.rating,
        PAGE_SIZE + 1,
        (filters.page - 1) * PAGE_SIZE
    ]);

    return {
        storyId,
        page: filters.page,
        pageSize: PAGE_SIZE,
        hasMore: rows.length > PAGE_SIZE,
        reviews: rows.slice(0, PAGE_SIZE)
            .map(formatReview)
    };
}

async function getMyReview(userId, storyId) {
    await ensureStoryAccess(userId, storyId);

    const [rows] = await pool.execute(`
        SELECT
            CAST(r.id AS CHAR) AS reviewId,
            CAST(r.story_id AS CHAR) AS storyId,
            r.rating,
            r.review_text AS reviewText,
            r.contains_spoilers AS containsSpoilers,
            r.status,
            FALSE AS spoilerHidden,
            r.created_at AS createdAt,
            r.updated_at AS updatedAt
        FROM story_reviews r
        JOIN ai_stories s ON s.id = r.story_id
        JOIN users author
          ON author.id = s.user_id
        LEFT JOIN story_publications pub
          ON pub.story_id = s.id
         AND pub.status = 'published'
        LEFT JOIN story_publication_details pd
          ON pd.publication_id = pub.id
        WHERE r.user_id = ?
          AND r.story_id = ?
          AND (
        s.user_id = ?
        OR (
            s.visibility = 'public'
            AND author.status = 'active'
            AND author.email_verified_at IS NOT NULL
            AND pd.publication_id IS NOT NULL
        )
    )
          AND s.status = 'active'
    `, [userId, storyId, userId]);

    return rows.length
        ? formatReview(rows[0])
        : null;
}

async function listMyReviews(userId, query = {}) {
    checkIds(userId);

    const filters = checkFilters(query);

    const includeSpoilers =
        filters.spoilers === "include";

    const orderBy = SORT_OPTIONS[filters.sort];

    const [rows] = await pool.execute(`
        SELECT
            CAST(r.id AS CHAR) AS reviewId,
            CAST(r.story_id AS CHAR) AS storyId,
            CASE WHEN s.user_id = r.user_id
                THEN s.title
                ELSE pd.title
            END AS storyTitle,
            CASE WHEN s.user_id = r.user_id
                THEN s.story_type
                ELSE pd.story_type
            END AS storyType,
            r.rating,
            CASE
                WHEN r.contains_spoilers = TRUE
                 AND ? = FALSE
                THEN NULL
                ELSE r.review_text
            END AS reviewText,
            r.contains_spoilers AS containsSpoilers,
            (
                r.contains_spoilers = TRUE
                AND ? = FALSE
            ) AS spoilerHidden,
            r.status,
            r.created_at AS createdAt,
            r.updated_at AS updatedAt
        FROM story_reviews r
        JOIN ai_stories s ON s.id = r.story_id
        JOIN users author
          ON author.id = s.user_id
        LEFT JOIN story_publications pub
          ON pub.story_id = s.id
         AND pub.status = 'published'
        LEFT JOIN story_publication_details pd
          ON pd.publication_id = pub.id
        WHERE r.user_id = ?
          AND (
        s.user_id = ?
        OR (
            s.visibility = 'public'
            AND author.status = 'active'
            AND author.email_verified_at IS NOT NULL
            AND pd.publication_id IS NOT NULL
        )
    )
          AND s.status = 'active'
          AND (? IS NULL OR r.rating = ?)
        ORDER BY ${orderBy}
        LIMIT ? OFFSET ?
    `, [
        includeSpoilers,
        includeSpoilers,
        userId,
        userId,
        filters.rating,
        filters.rating,
        PAGE_SIZE + 1,
        (filters.page - 1) * PAGE_SIZE
    ]);

    return {
        page: filters.page,
        pageSize: PAGE_SIZE,
        hasMore: rows.length > PAGE_SIZE,
        reviews: rows.slice(0, PAGE_SIZE)
            .map(formatReview)
    };
}

module.exports = {
    getRatingSummary,
    listReviews,
    getMyReview,
    listMyReviews
};
