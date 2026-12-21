"use strict";

const {
    checkIds,
    fail
} = require("./storyBookmarkModel");

async function checkLibraryStoryAccess(
    connection, userId, storyId
) {
    checkIds(userId, storyId);

    const [stories] = await connection.execute(`
        SELECT
            CAST(s.user_id AS CHAR) AS ownerId,
            s.visibility,
            s.status,
            u.status AS authorStatus,
            u.email_verified_at AS authorVerifiedAt
        FROM ai_stories s
        JOIN users u
          ON u.id = s.user_id
        WHERE s.id = ?
        FOR UPDATE
    `, [storyId]);

    if (
        !stories.length ||
        stories[0].status !== "active"
    ) {
        fail("LIBRARY_STORY_NOT_FOUND");
    }

    const story = stories[0];

    if (story.ownerId === userId) {
        return {
            storyId,
            isOwner: true,
            publicationId: null
        };
    }

    if (
        story.visibility !== "public" ||
        story.authorStatus !== "active" ||
        story.authorVerifiedAt === null
    ) {
        fail("LIBRARY_STORY_NOT_FOUND");
    }

    const [publications] = await connection.execute(`
        SELECT CAST(id AS CHAR) AS publicationId
        FROM story_publications
        WHERE story_id = ?
          AND status = 'published'
        FOR UPDATE
    `, [storyId]);

    if (!publications.length) {
        fail("LIBRARY_STORY_NOT_FOUND");
    }

    return {
        storyId,
        isOwner: false,
        publicationId: publications[0].publicationId
    };
}

async function checkReviewCompletion(
    connection, userId, access
) {
    if (access.isOwner) {
        const [rows] = await connection.execute(`
            SELECT rp.id
            FROM story_reading_progress rp
            JOIN story_chapters c
              ON c.story_id = rp.story_id
             AND c.id = rp.chapter_id
            WHERE rp.user_id = ?
              AND rp.story_id = ?
              AND rp.is_completed = TRUE
              AND c.is_ending = TRUE
            LIMIT 1
            FOR UPDATE
        `, [
            userId,
            access.storyId
        ]);

        if (rows.length) {
            return true;
        }

        const [publications] = await connection.execute(`
            SELECT CAST(id AS CHAR) AS publicationId
            FROM story_publications
            WHERE story_id = ?
              AND status = 'published'
            FOR UPDATE
        `, [access.storyId]);

        if (!publications.length) {
            fail("STORY_NOT_COMPLETED");
        }

        access = {
            ...access,
            publicationId: publications[0].publicationId
        };
    }

    if (!access.publicationId) {
        fail("STORY_NOT_COMPLETED");
    }

    const [rows] = await connection.execute(`
        SELECT rp.id
        FROM story_publication_reading_progress rp
        JOIN story_publication_chapters c
          ON c.publication_id = rp.publication_id
         AND c.id = rp.snapshot_id
        WHERE rp.user_id = ?
          AND rp.publication_id = ?
          AND rp.is_completed = TRUE
          AND c.is_ending = TRUE
        LIMIT 1
        FOR UPDATE
    `, [
        userId,
        access.publicationId
    ]);

    if (!rows.length) {
        fail("STORY_NOT_COMPLETED");
    }

    return true;
}

module.exports = {
    checkLibraryStoryAccess,
    checkReviewCompletion
};
