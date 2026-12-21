"use strict";

const pool = require("../config/db");

const {
    checkIds,
    fail
} = require("./storyBookmarkModel");

const {
    validatePublicationFilters
} = require("../validators/storyPublicationValidator");

const PAGE_SIZE = 20;

async function listMyPublications(
    userId, query = {}
) {
    checkIds(userId);

    const filters = validatePublicationFilters(query);

    if (!filters) {
        fail("INVALID_PUBLICATION_INPUT");
    }

    const [rows] = await pool.execute(`
        SELECT
            CAST(p.id AS CHAR) AS publicationId,
            CAST(p.story_id AS CHAR) AS storyId,
            p.version_number AS versionNumber,
            p.status,
            d.title,
            d.description,
            d.story_type AS storyType,
            d.language,
            d.story_length AS storyLength,
            d.allow_reader_branching AS allowReaderBranching,
            d.allow_contributions AS allowContributions,
            p.review_reason AS reviewReason,
            p.submitted_at AS submittedAt,
            p.reviewed_at AS reviewedAt,
            p.published_at AS publishedAt
        FROM story_publications p
        JOIN ai_stories s
          ON s.id = p.story_id
        JOIN story_publication_details d
          ON d.publication_id = p.id
        WHERE s.user_id = ?
          AND s.status = 'active'
          AND (? IS NULL OR p.status = ?)
        ORDER BY p.submitted_at DESC, p.id DESC
        LIMIT ? OFFSET ?
    `, [
        userId,
        filters.status,
        filters.status,
        PAGE_SIZE + 1,
        (filters.page - 1) * PAGE_SIZE
    ]);

    return {
        page: filters.page,
        pageSize: PAGE_SIZE,
        hasMore: rows.length > PAGE_SIZE,
        publications: rows.slice(0, PAGE_SIZE)
            .map(row => ({
                ...row,
                versionNumber: Number(row.versionNumber),
                allowReaderBranching:
                    Number(row.allowReaderBranching) === 1,
                allowContributions:
                    Number(row.allowContributions) === 1
            }))
    };
}

module.exports = {
    listMyPublications
};
