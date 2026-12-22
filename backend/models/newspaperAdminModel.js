"use strict";

const pool = require("../config/db");

const {
    transaction,
    checkIds,
    fail
} = require("./storyBookmarkModel");

const {
    validateIssue,
    validateArticle,
    validatePage
} = require("../validators/newspaperValidator");

async function lockAdmin(connection, userId) {
    checkIds(userId);

    const [rows] = await connection.execute(`
        SELECT u.id
        FROM users u
        JOIN roles r ON r.id = u.role_id
        WHERE u.id = ?
          AND u.status = 'active'
          AND u.email_verified_at IS NOT NULL
          AND r.name = 'admin'
        FOR UPDATE
    `, [userId]);

    if (!rows.length) {
        fail("NEWSPAPER_FORBIDDEN");
    }
}

async function lockIssue(connection, issueId) {
    checkIds(issueId);

    const [rows] = await connection.execute(`
        SELECT CAST(id AS CHAR) AS id, status
        FROM newspaper_issues
        WHERE id = ?
        FOR UPDATE
    `, [issueId]);

    if (!rows.length) {
        fail("NEWSPAPER_ISSUE_NOT_FOUND");
    }

    return rows[0];
}

function requireDraft(issue) {
    if (issue.status !== "draft") {
        fail("NEWSPAPER_INVALID_STATE");
    }
}

async function createIssue(userId, body) {
    const input = validateIssue(body);

    return transaction(async connection => {
        await lockAdmin(connection, userId);

        const [result] = await connection.execute(`
            INSERT INTO newspaper_issues (
                title,
                issue_date,
                editors_note,
                created_by,
                updated_by
            )
            VALUES (?, ?, ?, ?, ?)
        `, [
            input.title,
            input.issueDate,
            input.editorsNote,
            userId,
            userId
        ]);

        return {
            issueId: String(result.insertId),
            status: "draft"
        };
    });
}

async function updateIssue(userId, issueId, body) {
    const input = validateIssue(body);

    return transaction(async connection => {
        await lockAdmin(connection, userId);

        const issue = await lockIssue(connection, issueId);

        requireDraft(issue);

        await connection.execute(`
            UPDATE newspaper_issues
            SET title = ?,
                issue_date = ?,
                editors_note = ?,
                updated_by = ?
            WHERE id = ?
        `, [
            input.title,
            input.issueDate,
            input.editorsNote,
            userId,
            issueId
        ]);

        return { issueId, updated: true };
    });
}

async function listIssues(pageInput) {
    const page = validatePage(pageInput);
    const pageSize = 20;

    const [rows] = await pool.execute(`
        SELECT
            CAST(id AS CHAR) AS issueId,
            title,
            DATE_FORMAT(issue_date, '%Y-%m-%d') AS issueDate,
            status,
            CASE WHEN cover_image_url IS NOT NULL THEN CONCAT('/api/newspaper/admin/issues/', id, '/media/cover') ELSE NULL END AS coverImageUrl,
            CASE WHEN pdf_url IS NOT NULL THEN CONCAT('/api/newspaper/admin/issues/', id, '/media/pdf') ELSE NULL END AS pdfUrl,
            scheduled_at AS scheduledAt,
            published_at AS publishedAt,
            archived_at AS archivedAt
        FROM newspaper_issues
        ORDER BY issue_date DESC, id DESC
        LIMIT ? OFFSET ?
    `, [
        pageSize + 1,
        (page - 1) * pageSize
    ]);

    return {
        page,
        pageSize,
        hasMore: rows.length > pageSize,
        issues: rows.slice(0, pageSize)
    };
}

async function getIssue(issueId, pageInput) {
    checkIds(issueId);

    const page = validatePage(pageInput);
    const pageSize = 20;

    return transaction(async connection => {
        const [issues] = await connection.execute(`
            SELECT
                CAST(id AS CHAR) AS issueId,
                title,
                DATE_FORMAT(issue_date, '%Y-%m-%d') AS issueDate,
                editors_note AS editorsNote,
                CASE WHEN cover_image_url IS NOT NULL THEN CONCAT('/api/newspaper/admin/issues/', id, '/media/cover') ELSE NULL END AS coverImageUrl,
                CASE WHEN pdf_url IS NOT NULL THEN CONCAT('/api/newspaper/admin/issues/', id, '/media/pdf') ELSE NULL END AS pdfUrl,
                status,
                scheduled_at AS scheduledAt,
                published_at AS publishedAt,
                archived_at AS archivedAt
            FROM newspaper_issues
            WHERE id = ?
        `, [issueId]);

        if (!issues.length) {
            fail("NEWSPAPER_ISSUE_NOT_FOUND");
        }

        const [articles] = await connection.execute(`
            SELECT
                CAST(id AS CHAR) AS articleId,
                CAST(submission_id AS CHAR) AS submissionId,
                title,
                content,
                category,
                author_name AS authorName,
                display_order AS displayOrder
            FROM newspaper_articles
            WHERE issue_id = ?
            ORDER BY display_order, id
            LIMIT ? OFFSET ?
        `, [
            issueId,
            pageSize + 1,
            (page - 1) * pageSize
        ]);

        return {
            issue: issues[0],
            page,
            pageSize,
            hasMore: articles.length > pageSize,
            articles: articles.slice(0, pageSize)
        };
    });
}

async function createArticle(userId, issueId, body) {
    const input = validateArticle(body);

    return transaction(async connection => {
        await lockAdmin(connection, userId);

        const issue = await lockIssue(connection, issueId);

        requireDraft(issue);

        const [result] = await connection.execute(`
            INSERT INTO newspaper_articles (
                issue_id,
                title,
                content,
                category,
                author_name,
                display_order,
                created_by,
                updated_by
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `, [
            issueId,
            input.title,
            input.content,
            input.category,
            input.authorName,
            input.displayOrder,
            userId,
            userId
        ]);

        return {
            articleId: String(result.insertId),
            issueId
        };
    });
}

async function lockArticle(connection, articleId) {
    checkIds(articleId);

    const [references] = await connection.execute(`
        SELECT CAST(issue_id AS CHAR) AS issueId
        FROM newspaper_articles
        WHERE id = ?
    `, [articleId]);

    if (!references.length) {
        fail("NEWSPAPER_ARTICLE_NOT_FOUND");
    }

    const issue = await lockIssue(
        connection,
        references[0].issueId
    );

    requireDraft(issue);

    const [rows] = await connection.execute(`
        SELECT
            CAST(id AS CHAR) AS articleId,
            CAST(issue_id AS CHAR) AS issueId,
            CAST(submission_id AS CHAR) AS submissionId
        FROM newspaper_articles
        WHERE id = ?
          AND issue_id = ?
        FOR UPDATE
    `, [articleId, issue.id]);

    if (!rows.length) {
        fail("NEWSPAPER_ARTICLE_NOT_FOUND");
    }

    return rows[0];
}

async function updateArticle(userId, articleId, body) {
    const input = validateArticle(body);

    return transaction(async connection => {
        await lockAdmin(connection, userId);

        const article = await lockArticle(
            connection,
            articleId
        );

        if (article.submissionId !== null) {
            fail("NEWSPAPER_SUBMISSION_PROTECTED");
        }

        await connection.execute(`
            UPDATE newspaper_articles
            SET title = ?,
                content = ?,
                category = ?,
                author_name = ?,
                display_order = ?,
                updated_by = ?
            WHERE id = ?
        `, [
            input.title,
            input.content,
            input.category,
            input.authorName,
            input.displayOrder,
            userId,
            articleId
        ]);

        return { articleId, updated: true };
    });
}

async function deleteArticle(userId, articleId) {
    return transaction(async connection => {
        await lockAdmin(connection, userId);

        await lockArticle(connection, articleId);

        await connection.execute(`
            DELETE FROM newspaper_articles
            WHERE id = ?
        `, [articleId]);

        return { articleId, deleted: true };
    });
}

module.exports = {
    lockAdmin,
    lockIssue,
    requireDraft,
    createIssue,
    updateIssue,
    listIssues,
    getIssue,
    createArticle,
    updateArticle,
    deleteArticle
};
