"use strict";

const pool = require("../config/db");

const {
    checkIds,
    fail
} = require("./storyBookmarkModel");

const PAGE_SIZE = 20;

function checkPage(page) {
    if (
        !Number.isInteger(page) ||
        page < 1 ||
        page > 9999
    ) {
        fail("INVALID_CONTRIBUTION_INPUT");
    }
}

const SELECT_FIELDS = `
    CAST(c.id AS CHAR) AS contributionId,
    CAST(c.story_id AS CHAR) AS storyId,
    CAST(c.publication_id AS CHAR) AS publicationId,
    CAST(c.parent_snapshot_id AS CHAR) AS parentSnapshotId,
    CAST(c.merged_chapter_id AS CHAR) AS mergedChapterId,
    d.title AS storyTitle,
    c.contribution_type AS contributionType,
    c.title,
    c.content,
    c.status,
    c.review_reason AS reviewReason,
    c.reviewed_at AS reviewedAt,
    c.created_at AS createdAt,
    c.updated_at AS updatedAt
`;

function paginate(rows, page) {
    return {
        page,
        pageSize: PAGE_SIZE,
        hasMore: rows.length > PAGE_SIZE,
        contributions: rows.slice(0, PAGE_SIZE)
    };
}

async function listMyContributions(
    userId, page = 1
) {
    checkIds(userId);
    checkPage(page);

    const [rows] = await pool.execute(`
        SELECT ${SELECT_FIELDS}
        FROM story_contributions c
        JOIN story_publication_details d
          ON d.publication_id = c.publication_id
        WHERE c.contributor_id = ?
        ORDER BY c.created_at DESC, c.id DESC
        LIMIT ? OFFSET ?
    `, [
        userId,
        PAGE_SIZE + 1,
        (page - 1) * PAGE_SIZE
    ]);

    return paginate(rows, page);
}

async function listReceivedContributions(
    userId, storyId, page = 1
) {
    checkIds(userId, storyId);
    checkPage(page);

    const [stories] = await pool.execute(`
        SELECT id
        FROM ai_stories
        WHERE id = ?
          AND user_id = ?
          AND status = 'active'
    `, [storyId, userId]);

    if (!stories.length) {
        fail("LIBRARY_STORY_NOT_FOUND");
    }

    const [rows] = await pool.execute(`
        SELECT
            ${SELECT_FIELDS},
            u.username AS contributorUsername
        FROM story_contributions c
        JOIN ai_stories s
          ON s.id = c.story_id
        JOIN story_publication_details d
          ON d.publication_id = c.publication_id
        LEFT JOIN users u
          ON u.id = c.contributor_id
        WHERE c.story_id = ?
          AND s.user_id = ?
          AND s.status = 'active'
          AND c.status <> 'withdrawn'
        ORDER BY c.created_at DESC, c.id DESC
        LIMIT ? OFFSET ?
    `, [
        storyId,
        userId,
        PAGE_SIZE + 1,
        (page - 1) * PAGE_SIZE
    ]);

    return paginate(rows, page);
}

module.exports = {
    listMyContributions,
    listReceivedContributions
};
