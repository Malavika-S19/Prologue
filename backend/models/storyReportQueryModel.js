"use strict";

const pool = require("../config/db");

const {
    checkIds,
    fail
} = require("./storyBookmarkModel");

const {
    validatePage,
    validBody
} = require("../validators/storyReadingValidator");

async function listReports(actorId, query = {}) {
    checkIds(actorId);

    if (!validBody(query, ["page", "status"])) {
        fail("INVALID_REPORT_INPUT");
    }

    const page = validatePage(query.page);

    const status = query.status ?? "pending";

    if (
        page === null ||
        ![
            "pending",
            "under_review",
            "resolved",
            "dismissed"
        ].includes(status)
    ) {
        fail("INVALID_REPORT_INPUT");
    }

    const [actors] = await pool.execute(`
        SELECT u.id
        FROM users u
        JOIN roles r ON r.id = u.role_id
        WHERE u.id = ?
          AND u.status = 'active'
          AND u.email_verified_at IS NOT NULL
          AND r.name IN ('admin', 'moderator')
    `, [actorId]);

    if (!actors.length) {
        fail("PUBLICATION_MODERATION_FORBIDDEN");
    }

    const pageSize = 20;

    const [rows] = await pool.execute(`
        SELECT
            CAST(r.id AS CHAR) AS reportId,
            CAST(r.story_id AS CHAR) AS storyId,
            CAST(r.publication_id AS CHAR)
                AS publicationId,
            d.title AS storyTitle,
            r.category,
            r.description,
            r.status,
            reporter.username AS reporterUsername,
            r.resolution_reason AS resolutionReason,
            r.resolved_at AS resolvedAt,
            r.created_at AS createdAt
        FROM story_reports r
        JOIN story_publication_details d
          ON d.publication_id = r.publication_id
        LEFT JOIN users reporter
          ON reporter.id = r.reporter_id
        WHERE r.status = ?
        ORDER BY r.created_at ASC, r.id ASC
        LIMIT ? OFFSET ?
    `, [
        status,
        pageSize + 1,
        (page - 1) * pageSize
    ]);

    return {
        page,
        pageSize,
        hasMore: rows.length > pageSize,
        reports: rows.slice(0, pageSize)
    };
}

module.exports = { listReports };
