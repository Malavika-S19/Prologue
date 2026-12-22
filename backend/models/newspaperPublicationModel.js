"use strict";

const {
    transaction,
    fail
} = require("./storyBookmarkModel");

const {
    lockAdmin,
    lockIssue
} = require("./newspaperAdminModel");

function validateSchedule(body) {
    if (
        !body ||
        typeof body !== "object" ||
        Array.isArray(body) ||
        Object.keys(body).length !== 1 ||
        typeof body.scheduledAt !== "string" ||
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(
            body.scheduledAt
        )
    ) {
        fail("INVALID_NEWSPAPER_INPUT");
    }

    const date = new Date(body.scheduledAt);

    if (
        !Number.isFinite(date.getTime()) ||
        date.toISOString().replace(".000Z", "Z") !==
            body.scheduledAt ||
        date.getUTCFullYear() < 1000
    ) {
        fail("INVALID_NEWSPAPER_INPUT");
    }

    return body.scheduledAt
        .replace("T", " ")
        .replace("Z", "");
}

async function requireArticles(connection, issueId) {
    const [rows] = await connection.execute(`
        SELECT id
        FROM newspaper_articles
        WHERE issue_id = ?
        LIMIT 1
        FOR UPDATE
    `, [issueId]);

    if (!rows.length) {
        fail("NEWSPAPER_EMPTY_ISSUE");
    }
}

async function scheduleIssue(adminId, issueId, body) {
    const scheduledAt = validateSchedule(body);

    return transaction(async connection => {
        await lockAdmin(connection, adminId);

        const issue = await lockIssue(
            connection, issueId
        );

        if (issue.status !== "draft") {
            fail("NEWSPAPER_INVALID_STATE");
        }

        await requireArticles(connection, issueId);

        const [result] = await connection.execute(`
            UPDATE newspaper_issues
            SET status = 'scheduled',
                scheduled_at = ?,
                updated_by = ?
            WHERE id = ?
              AND ? > UTC_TIMESTAMP()
        `, [
            scheduledAt,
            adminId,
            issueId,
            scheduledAt
        ]);

        if (!result.affectedRows) {
            fail("INVALID_NEWSPAPER_INPUT");
        }

        return {
            issueId,
            status: "scheduled",
            scheduledAt: body.scheduledAt
        };
    });
}

async function cancelSchedule(adminId, issueId) {
    return transaction(async connection => {
        await lockAdmin(connection, adminId);

        const issue = await lockIssue(
            connection, issueId
        );

        if (issue.status !== "scheduled") {
            fail("NEWSPAPER_INVALID_STATE");
        }

        await connection.execute(`
            UPDATE newspaper_issues
            SET status = 'draft',
                scheduled_at = NULL,
                updated_by = ?
            WHERE id = ?
        `, [adminId, issueId]);

        return { issueId, status: "draft" };
    });
}

async function publishIssue(adminId, issueId) {
    return transaction(async connection => {
        await lockAdmin(connection, adminId);

        const issue = await lockIssue(
            connection, issueId
        );

        if (!["draft", "scheduled"].includes(issue.status)) {
            fail("NEWSPAPER_INVALID_STATE");
        }

        await requireArticles(connection, issueId);

        await connection.execute(`
            UPDATE newspaper_issues
            SET status = 'published',
                published_at = UTC_TIMESTAMP(),
                updated_by = ?
            WHERE id = ?
        `, [adminId, issueId]);

        return { issueId, status: "published" };
    });
}

async function archiveIssue(adminId, issueId) {
    return transaction(async connection => {
        await lockAdmin(connection, adminId);

        const issue = await lockIssue(
            connection, issueId
        );

        if (issue.status !== "published") {
            fail("NEWSPAPER_INVALID_STATE");
        }

        await connection.execute(`
            UPDATE newspaper_issues
            SET status = 'archived',
                archived_at = UTC_TIMESTAMP(),
                updated_by = ?
            WHERE id = ?
        `, [adminId, issueId]);

        return { issueId, status: "archived" };
    });
}

async function publishDueIssues() {
    return transaction(async connection => {
        const [rows] = await connection.execute(`
            SELECT CAST(id AS CHAR) AS issueId
            FROM newspaper_issues
            WHERE status = 'scheduled'
              AND scheduled_at <= UTC_TIMESTAMP()
            ORDER BY scheduled_at, id
            LIMIT 50
            FOR UPDATE SKIP LOCKED
        `);

        let published = 0;

        for (const row of rows) {
            const [articles] = await connection.execute(`
                SELECT id
                FROM newspaper_articles
                WHERE issue_id = ?
                LIMIT 1
                FOR UPDATE
            `, [row.issueId]);

            if (!articles.length) {
                continue;
            }

            const [result] = await connection.execute(`
                UPDATE newspaper_issues
                SET status = 'published',
                    published_at = UTC_TIMESTAMP()
                WHERE id = ?
                  AND status = 'scheduled'
                  AND scheduled_at <= UTC_TIMESTAMP()
            `, [row.issueId]);

            published += result.affectedRows;
        }

        return { published };
    });
}

module.exports = {
    validateSchedule,
    scheduleIssue,
    cancelSchedule,
    publishIssue,
    archiveIssue,
    publishDueIssues
};
