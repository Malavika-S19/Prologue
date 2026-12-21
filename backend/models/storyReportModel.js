"use strict";

const {
    transaction,
    lockUser,
    checkIds,
    fail
} = require("./storyBookmarkModel");

const {
    validateReport
} = require("../validators/storyPublicationValidator");

async function submitReport(
    userId, publicationId, input
) {
    checkIds(userId, publicationId);

    const report = validateReport(input);

    if (!report) {
        fail("INVALID_REPORT_INPUT");
    }

    return transaction(async connection => {
        await lockUser(connection, userId);

        const [publications] = await connection.execute(`
            SELECT
                CAST(p.story_id AS CHAR) AS storyId,
                CAST(s.user_id AS CHAR) AS ownerId
            FROM story_publications p
            JOIN ai_stories s
              ON s.id = p.story_id
            JOIN users u
              ON u.id = s.user_id
            WHERE p.id = ?
              AND p.status = 'published'
              AND s.status = 'active'
              AND s.visibility = 'public'
              AND u.status = 'active'
              AND u.email_verified_at IS NOT NULL
            FOR UPDATE
        `, [publicationId]);

        if (!publications.length) {
            fail("PUBLICATION_NOT_FOUND");
        }

        const publication = publications[0];

        if (publication.ownerId === userId) {
            fail("REPORT_OWN_STORY");
        }

        const [existing] = await connection.execute(`
            SELECT
                CAST(id AS CHAR) AS reportId,
                status
            FROM story_reports
            WHERE reporter_id = ?
              AND publication_id = ?
              AND status IN (
                  'pending', 'under_review'
              )
            FOR UPDATE
        `, [userId, publicationId]);

        if (existing.length) {
            fail("REPORT_ALREADY_EXISTS");
        }

        const [result] = await connection.execute(`
            INSERT INTO story_reports (
                story_id,
                publication_id,
                reporter_id,
                category,
                description,
                status
            )
            VALUES (?, ?, ?, ?, ?, 'pending')
        `, [
            publication.storyId,
            publicationId,
            userId,
            report.category,
            report.description
        ]);

        return {
            reportId: String(result.insertId),
            storyId: publication.storyId,
            publicationId,
            category: report.category,
            status: "pending"
        };
    });
}

module.exports = {
    submitReport
};
