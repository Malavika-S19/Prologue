"use strict";

const {
    transaction,
    checkIds,
    fail
} = require("./storyBookmarkModel");

const {
    lockModerator
} = require("./storyModerationModel");

const {
    validateReportResolution
} = require("../validators/storyPublicationValidator");

async function lockReport(
    connection, actorId, reportId
) {
    const [rows] = await connection.execute(`
        SELECT
            r.status,
            CAST(r.reporter_id AS CHAR) AS reporterId,
            CAST(s.user_id AS CHAR) AS ownerId
        FROM story_reports r
        JOIN ai_stories s
          ON s.id = r.story_id
        WHERE r.id = ?
        FOR UPDATE
    `, [reportId]);

    if (!rows.length) {
        fail("REPORT_NOT_FOUND");
    }

    const report = rows[0];

    if (
        report.reporterId === actorId ||
        report.ownerId === actorId
    ) {
        fail("REPORT_SELF_MODERATION");
    }

    return report;
}

async function beginReportReview(
    actorId, reportId
) {
    checkIds(actorId, reportId);

    return transaction(async connection => {
        await lockModerator(connection, actorId);

        const report = await lockReport(
            connection, actorId, reportId
        );

        if (report.status !== "pending") {
            fail("REPORT_INVALID_STATE");
        }

        await connection.execute(`
            UPDATE story_reports
            SET status = 'under_review'
            WHERE id = ?
        `, [reportId]);

        return {
            reportId,
            status: "under_review"
        };
    });
}

async function resolveReport(
    actorId, reportId, input
) {
    checkIds(actorId, reportId);

    const resolution =
        validateReportResolution(input);

    if (!resolution) {
        fail("INVALID_REPORT_INPUT");
    }

    return transaction(async connection => {
        await lockModerator(connection, actorId);

        const report = await lockReport(
            connection, actorId, reportId
        );

        if (![
            "pending",
            "under_review"
        ].includes(report.status)) {
            fail("REPORT_INVALID_STATE");
        }

        await connection.execute(`
            UPDATE story_reports
            SET status = ?,
                resolved_by = ?,
                resolution_reason = ?,
                resolved_at = UTC_TIMESTAMP()
            WHERE id = ?
        `, [
            resolution.status,
            actorId,
            resolution.reason,
            reportId
        ]);

        return {
            reportId,
            status: resolution.status
        };
    });
}

module.exports = {
    beginReportReview,
    resolveReport
};
