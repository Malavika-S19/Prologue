"use strict";

const pool = require("../config/db");

const {
    transaction,
    checkIds,
    fail
} = require("./storyBookmarkModel");

const {
    validatePage
} = require("../validators/newspaperValidator");

const issueFields = `
    CAST(id AS CHAR) AS issueId,
    title,
    DATE_FORMAT(issue_date, '%Y-%m-%d') AS issueDate,
    editors_note AS editorsNote,
    CASE WHEN cover_image_url IS NOT NULL THEN CONCAT('/api/newspaper/issues/', id, '/media/cover') ELSE NULL END AS coverImageUrl,
    CASE WHEN pdf_url IS NOT NULL THEN CONCAT('/api/newspaper/issues/', id, '/media/pdf') ELSE NULL END AS pdfUrl,
    status,
    published_at AS publishedAt
`;

async function listIssues(pageInput, statusInput) {
    const page = validatePage(pageInput);
    const pageSize = 20;

    if (
        statusInput !== undefined &&
        !["published", "archived"].includes(statusInput)
    ) {
        fail("INVALID_NEWSPAPER_INPUT");
    }

    const params = [];

    const filter = statusInput === undefined
        ? "status IN ('published', 'archived')"
        : "status = ?";

    if (statusInput !== undefined) {
        params.push(statusInput);
    }

    const [rows] = await pool.execute(`
        SELECT ${issueFields}
        FROM newspaper_issues
        WHERE ${filter}
        ORDER BY issue_date DESC, id DESC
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
        issues: rows.slice(0, pageSize)
    };
}

async function getLatestIssue() {
    const [rows] = await pool.execute(`
        SELECT ${issueFields}
        FROM newspaper_issues
        WHERE status = 'published'
        ORDER BY issue_date DESC, id DESC
        LIMIT 1
    `);

    if (!rows.length) {
        fail("NEWSPAPER_ISSUE_NOT_FOUND");
    }

    return rows[0];
}

async function getIssue(issueId, pageInput) {
    checkIds(issueId);

    const page = validatePage(pageInput);
    const pageSize = 20;

    return transaction(async connection => {
        const [issues] = await connection.execute(`
            SELECT ${issueFields}
            FROM newspaper_issues
            WHERE id = ?
              AND status IN ('published', 'archived')
        `, [issueId]);

        if (!issues.length) {
            fail("NEWSPAPER_ISSUE_NOT_FOUND");
        }

        const [articles] = await connection.execute(`
            SELECT
                CAST(id AS CHAR) AS articleId,
                title,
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

async function getArticle(articleId) {
    checkIds(articleId);

    const [rows] = await pool.execute(`
        SELECT
            CAST(a.id AS CHAR) AS articleId,
            CAST(a.issue_id AS CHAR) AS issueId,
            a.title,
            a.content,
            a.category,
            a.author_name AS authorName,
            a.display_order AS displayOrder
        FROM newspaper_articles a
        JOIN newspaper_issues i
            ON i.id = a.issue_id
        WHERE a.id = ?
          AND i.status IN ('published', 'archived')
    `, [articleId]);

    if (!rows.length) {
        fail("NEWSPAPER_ARTICLE_NOT_FOUND");
    }

    return rows[0];
}

module.exports = {
    listIssues,
    getLatestIssue,
    getIssue,
    getArticle
};
