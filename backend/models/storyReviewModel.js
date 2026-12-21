"use strict";

const {
    validateReview
} = require("../validators/storyReviewValidator");

const {
    transaction,
    lockUser,
    checkStory,
    checkIds,
    fail
} = require("./storyBookmarkModel");

async function checkCompletion(
    connection, userId, storyId
) {
    const [rows] = await connection.execute(`
        SELECT p.id
        FROM story_reading_progress p
        JOIN story_chapters c
          ON c.id = p.chapter_id
         AND c.story_id = p.story_id
        WHERE p.user_id = ?
          AND p.story_id = ?
          AND p.is_completed = TRUE
          AND c.is_ending = TRUE
        LIMIT 1
        FOR UPDATE
    `, [userId, storyId]);

    if (!rows.length) {
        fail("STORY_NOT_COMPLETED");
    }
}

async function saveReview(userId, storyId, input) {
    checkIds(userId, storyId);

    const review = validateReview(input);

    if (!review) {
        fail("INVALID_REVIEW_INPUT");
    }

    return transaction(async connection => {
        await lockUser(connection, userId);

        await checkStory(
            connection, userId, storyId
        );

        await checkCompletion(
            connection, userId, storyId
        );

        const [existing] = await connection.execute(`
            SELECT
                CAST(id AS CHAR) AS reviewId,
                status
            FROM story_reviews
            WHERE user_id = ?
              AND story_id = ?
            FOR UPDATE
        `, [userId, storyId]);

        if (existing.length) {
            if (existing[0].status === "hidden") {
                fail("REVIEW_MODERATED");
            }

            await connection.execute(`
                UPDATE story_reviews
                SET rating = ?,
                    review_text = ?,
                    contains_spoilers = ?
                WHERE user_id = ?
                  AND story_id = ?
            `, [
                review.rating,
                review.reviewText,
                review.containsSpoilers,
                userId,
                storyId
            ]);

            return {
                reviewId: existing[0].reviewId,
                storyId,
                ...review,
                created: false
            };
        }

        const [result] = await connection.execute(`
            INSERT INTO story_reviews (
                user_id,
                story_id,
                rating,
                review_text,
                contains_spoilers
            )
            VALUES (?, ?, ?, ?, ?)
        `, [
            userId,
            storyId,
            review.rating,
            review.reviewText,
            review.containsSpoilers
        ]);

        return {
            reviewId: String(result.insertId),
            storyId,
            ...review,
            created: true
        };
    });
}

async function deleteReview(userId, storyId) {
    checkIds(userId, storyId);

    return transaction(async connection => {
        await lockUser(connection, userId);

        const [existing] = await connection.execute(`
            SELECT id, status
            FROM story_reviews
            WHERE user_id = ?
              AND story_id = ?
            FOR UPDATE
        `, [userId, storyId]);

        if (!existing.length) {
            fail("REVIEW_NOT_FOUND");
        }

        if (existing[0].status === "hidden") {
            fail("REVIEW_MODERATED");
        }

        await connection.execute(`
            DELETE FROM story_reviews
            WHERE user_id = ?
              AND story_id = ?
        `, [userId, storyId]);

        return {
            storyId,
            deleted: true
        };
    });
}

module.exports = {
    saveReview,
    deleteReview
};
