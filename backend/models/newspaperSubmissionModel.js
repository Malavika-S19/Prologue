"use strict";

const pool = require("../config/db");

const {
    transaction,
    checkIds,
    fail
} = require("./storyBookmarkModel");

const {
    lockAdmin,
    lockIssue,
    requireDraft
} = require("./newspaperAdminModel");

const {
    validatePage
} = require("../validators/newspaperValidator");

const {
    validateSubmission,
    validateReview,
    validateStatus,
    validatePlacement
} = require("../validators/newspaperSubmissionValidator");

async function createSubmission(userId, body) {
    checkIds(userId);

    const input = validateSubmission(body);

    return transaction(async connection => {
        const [users] = await connection.execute(`
            SELECT full_name
            FROM users
            WHERE id = ?
              AND status = 'active'
              AND email_verified_at IS NOT NULL
            FOR UPDATE
        `, [userId]);

        if (!users.length) {
            fail("NEWSPAPER_FORBIDDEN");
        }

        const [result] = await connection.execute(`
            INSERT INTO newspaper_submissions (
                user_id,
                title,
                content,
                category,
                author_name
            )
            VALUES (?, ?, ?, ?, ?)
        `, [
            userId,
            input.title,
            input.content,
            input.category,
            users[0].full_name
        ]);

        return {
            submissionId: String(result.insertId),
            status: "pending"
        };
    });
}

async function listSubmissions({
    userId,
    pageInput,
    statusInput
}) {
    const page = validatePage(pageInput);
    const status = validateStatus(statusInput);
    const pageSize = 20;

    const conditions = [];
    const params = [];

    if (userId !== undefined) {
        checkIds(userId);
        conditions.push("s.user_id = ?");
        params.push(userId);
    }

    if (status !== null) {
        conditions.push("s.status = ?");
        params.push(status);
    }

    const where = conditions.length
        ? "WHERE " + conditions.join(" AND ")
        : "";

    const [rows] = await pool.execute(`
        SELECT
            CAST(s.id AS CHAR) AS submissionId,
            s.title,
            s.category,
            s.author_name AS authorName,
            s.status,
            s.review_note AS reviewNote,
            s.reviewed_at AS reviewedAt,
            s.created_at AS createdAt,
            CAST(a.issue_id AS CHAR) AS issueId
        FROM newspaper_submissions s
        LEFT JOIN newspaper_articles a
            ON a.submission_id = s.id
        ${where}
        ORDER BY s.created_at DESC, s.id DESC
        LIMIT ? OFFSET ?
    `, [
        ...params,
        pageSize + 1,
        (page - 1) * pageSize
    ]);

    return {
        page,
        pageSize,
        hasMore: rows.length > pageSize,
        submissions: rows.slice(0, pageSize)
    };
}

async function getSubmission(submissionId, userId) {
    checkIds(submissionId);

    const params = [submissionId];

    let ownerCondition = "";

    if (userId !== undefined) {
        checkIds(userId);
        ownerCondition = "AND s.user_id = ?";
        params.push(userId);
    }

    const [rows] = await pool.execute(`
        SELECT
            CAST(s.id AS CHAR) AS submissionId,
            s.title,
            s.content,
            s.category,
            s.author_name AS authorName,
            s.status,
            s.review_note AS reviewNote,
            s.reviewed_at AS reviewedAt,
            s.created_at AS createdAt,
            CAST(a.issue_id AS CHAR) AS issueId
        FROM newspaper_submissions s
        LEFT JOIN newspaper_articles a
            ON a.submission_id = s.id
        WHERE s.id = ?
        ${ownerCondition}
    `, params);

    if (!rows.length) {
        fail("NEWSPAPER_SUBMISSION_NOT_FOUND");
    }

    return rows[0];
}

async function lockSubmission(connection, submissionId) {
    checkIds(submissionId);

    const [rows] = await connection.execute(`
        SELECT
            CAST(id AS CHAR) AS submissionId,
            title,
            content,
            category,
            author_name AS authorName,
            status
        FROM newspaper_submissions
        WHERE id = ?
        FOR UPDATE
    `, [submissionId]);

    if (!rows.length) {
        fail("NEWSPAPER_SUBMISSION_NOT_FOUND");
    }

    return rows[0];
}

async function reviewSubmission(
    adminId,
    submissionId,
    body
) {
    const input = validateReview(body);

    return transaction(async connection => {
        await lockAdmin(connection, adminId);

        const submission = await lockSubmission(
            connection,
            submissionId
        );

        if (submission.status !== "pending") {
            fail("NEWSPAPER_INVALID_STATE");
        }

        await connection.execute(`
            UPDATE newspaper_submissions
            SET status = ?,
                reviewed_by = ?,
                review_note = ?,
                reviewed_at = UTC_TIMESTAMP()
            WHERE id = ?
        `, [
            input.status,
            adminId,
            input.reviewNote,
            submissionId
        ]);

        return {
            submissionId,
            status: input.status,
            reviewed: true
        };
    });
}

async function includeSubmission(
    adminId,
    issueId,
    submissionId,
    body
) {
    const input = validatePlacement(body);

    return transaction(async connection => {
        await lockAdmin(connection, adminId);

        const issue = await lockIssue(
            connection,
            issueId
        );

        requireDraft(issue);

        const submission = await lockSubmission(
            connection,
            submissionId
        );

        if (submission.status !== "approved") {
            fail("NEWSPAPER_INVALID_STATE");
        }

        const [existing] = await connection.execute(`
            SELECT id
            FROM newspaper_articles
            WHERE submission_id = ?
            FOR UPDATE
        `, [submissionId]);

        if (existing.length) {
            fail("NEWSPAPER_RESOURCE_CONFLICT");
        }

        const [result] = await connection.execute(`
            INSERT INTO newspaper_articles (
                issue_id,
                submission_id,
                title,
                content,
                category,
                author_name,
                display_order,
                created_by,
                updated_by
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, [
            issueId,
            submissionId,
            submission.title,
            submission.content,
            submission.category,
            submission.authorName,
            input.displayOrder,
            adminId,
            adminId
        ]);

        return {
            articleId: String(result.insertId),
            issueId,
            submissionId
        };
    });
}

module.exports = {
    createSubmission,
    listSubmissions,
    getSubmission,
    reviewSubmission,
    includeSubmission
};
