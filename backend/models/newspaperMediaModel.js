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
    validateKind
} = require("../validators/newspaperMediaValidator");

const {
    validateReference
} = require("../services/newspaperStorageService");

function column(kind) {
    validateKind(kind);

    return kind === "cover"
        ? "cover_image_url"
        : "pdf_url";
}

async function checkDraft(adminId, issueId) {
    return transaction(async connection => {
        await lockAdmin(connection, adminId);

        const issue = await lockIssue(
            connection, issueId
        );

        requireDraft(issue);
    });
}

async function replaceMedia(
    adminId,
    issueId,
    kind,
    reference
) {
    const field = column(kind);

    if (reference !== null) {
        validateReference(kind, reference);
    }

    return transaction(async connection => {
        await lockAdmin(connection, adminId);

        const issue = await lockIssue(
            connection, issueId
        );

        requireDraft(issue);

        const [rows] = await connection.execute(`
            SELECT ${field} AS previousReference
            FROM newspaper_issues
            WHERE id = CAST(? AS UNSIGNED)
            FOR UPDATE
        `, [issueId]);

        await connection.execute(`
            UPDATE newspaper_issues
            SET ${field} = ?,
                updated_by = CAST(? AS UNSIGNED)
            WHERE id = CAST(? AS UNSIGNED)
        `, [
            reference,
            adminId,
            issueId
        ]);

        return {
            issueId,
            kind,
            previousReference: rows[0].previousReference
        };
    });
}

async function getMedia(issueId, kind, adminId) {
    checkIds(issueId);

    const field = column(kind);

    return transaction(async connection => {
        if (adminId !== undefined) {
            await lockAdmin(connection, adminId);
        }

        const filter = adminId === undefined
            ? "AND status IN ('published', 'archived')"
            : "";

        const [rows] = await connection.execute(`
            SELECT ${field} AS reference
            FROM newspaper_issues
            WHERE id = CAST(? AS UNSIGNED)
            ${filter}
        `, [issueId]);

        if (!rows.length || !rows[0].reference) {
            fail("NEWSPAPER_MEDIA_NOT_FOUND");
        }

        return rows[0].reference;
    });
}

module.exports = {
    checkDraft,
    replaceMedia,
    getMedia
};
