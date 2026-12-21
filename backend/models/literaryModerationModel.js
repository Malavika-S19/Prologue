"use strict";

const {
    transaction, lockUser, checkIds, fail
} = require("./storyBookmarkModel");

const {
    checkPostAccess
} = require("./literaryAccessModel");

const {
    text, invalid
} = require("../validators/literaryPostValidator");

const {
    validBody, validatePage
} = require("../validators/storyReadingValidator");

async function requireModerator(connection, userId) {
    checkIds(userId);

    const [rows] = await connection.execute(`
        SELECT r.name AS role
        FROM users u
        JOIN roles r ON r.id = u.role_id
        WHERE u.id = ?
          AND u.status = 'active'
          AND u.email_verified_at IS NOT NULL
          AND r.name IN ('admin','moderator')
        FOR UPDATE
    `, [userId]);

    if (!rows.length) {
        fail("PUBLICATION_MODERATION_FORBIDDEN");
    }

    return rows[0].role;
}

async function submitReport(userId, postId, input) {
    checkIds(userId, postId);

    if (!validBody(input, [
        "commentId", "reason", "description"
    ])) invalid();

    const reasons = [
        "spam", "harassment", "inappropriate",
        "copyright", "other"
    ];

    if (!reasons.includes(input.reason)) invalid();

    const description = text(
        input.description, 1000, false
    );

    const commentId = input.commentId ?? null;

    if (commentId !== null) checkIds(commentId);

    return transaction(async connection => {
        await lockUser(connection, userId);

        const post = await checkPostAccess(
            connection, userId, postId
        );

        let ownerId = post.authorId;

        if (commentId !== null) {
            const [comments] = await connection.execute(`
                SELECT CAST(c.user_id AS CHAR) AS ownerId
                FROM literary_comments c
                JOIN users u ON u.id = c.user_id
                WHERE c.id = ?
                  AND c.post_id = ?
                  AND c.status = 'active'
                  AND u.status = 'active'
                  AND u.email_verified_at IS NOT NULL
                FOR UPDATE
            `, [commentId, postId]);

            if (!comments.length) {
                fail("LIBRARY_STORY_NOT_FOUND");
            }

            ownerId = comments[0].ownerId;
        }

        if (ownerId === userId) {
            fail("REPORT_OWN_STORY");
        }

        const targetPost = commentId === null
            ? postId : null;

        const [existing] = await connection.execute(`
            SELECT CAST(id AS CHAR) AS reportId
            FROM literary_reports
            WHERE reporter_id = ?
              AND post_id <=> ?
              AND comment_id <=> ?
              AND status IN ('pending','under_review')
            FOR UPDATE
        `, [userId, targetPost, commentId]);

        if (existing.length) {
            return {
                reportId: existing[0].reportId,
                alreadyReported: true
            };
        }

        await connection.execute(`
            INSERT INTO literary_reports (
                reporter_id, post_id, comment_id,
                reason, description
            )
            VALUES (?, ?, ?, ?, ?)
        `, [
            userId, targetPost, commentId,
            input.reason, description
        ]);

        const [rows] = await connection.query(`
            SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id
        `);

        return {
            reportId: rows[0].id,
            status: "pending",
            alreadyReported: false
        };
    });
}

async function listReports(userId, query = {}) {
    if (!validBody(query, ["status", "page"])) invalid();

    const status = query.status ?? "pending";
    const page = validatePage(query.page);

    if (!page || ![
        "pending", "under_review", "resolved", "dismissed"
    ].includes(status)) invalid();

    return transaction(async connection => {
        await requireModerator(connection, userId);

        const [rows] = await connection.execute(`
            SELECT
                CAST(r.id AS CHAR) AS reportId,
                CAST(r.reporter_id AS CHAR) AS reporterId,
                CAST(r.post_id AS CHAR) AS postId,
                CAST(r.comment_id AS CHAR) AS commentId,
                r.reason,
                r.description,
                r.status,
                r.resolution,
                r.created_at AS createdAt,
                r.reviewed_at AS reviewedAt,
                p.title AS postTitle,
                p.content AS postContent,
                c.content AS commentContent
            FROM literary_reports r
            LEFT JOIN literary_comments c
              ON c.id = r.comment_id
            LEFT JOIN literary_posts p
              ON p.id = COALESCE(r.post_id, c.post_id)
            WHERE r.status = ?
            ORDER BY r.created_at DESC, r.id DESC
            LIMIT 21 OFFSET ?
        `, [status, (page - 1) * 20]);

        return {
            page,
            pageSize: 20,
            hasMore: rows.length > 20,
            reports: rows.slice(0, 20)
        };
    });
}

async function writeLog(connection, data) {
    await connection.execute(`
        INSERT INTO literary_moderation_logs (
            actor_id, post_id, comment_id,
            report_id, action, reason
        )
        VALUES (?, ?, ?, ?, ?, ?)
    `, [
        data.actorId,
        data.postId ?? null,
        data.commentId ?? null,
        data.reportId ?? null,
        data.action,
        data.reason
    ]);
}

async function reviewReport(userId, reportId, input) {
    checkIds(userId, reportId);

    if (!validBody(input, ["action", "reason"])) invalid();

    const action = input.action;
    const reason = text(input.reason, 1000);

    if (!["review", "resolve", "dismiss"].includes(action)) {
        invalid();
    }

    return transaction(async connection => {
        const role = await requireModerator(
            connection, userId
        );

        const [rows] = await connection.execute(`
            SELECT
                CAST(r.reporter_id AS CHAR) AS reporterId,
                CAST(r.post_id AS CHAR) AS postId,
                CAST(r.comment_id AS CHAR) AS commentId,
                CAST(COALESCE(c.user_id,p.user_id)
                    AS CHAR) AS ownerId,
                r.status
            FROM literary_reports r
            LEFT JOIN literary_comments c
              ON c.id = r.comment_id
            LEFT JOIN literary_posts p
              ON p.id = COALESCE(r.post_id,c.post_id)
            WHERE r.id = ?
            FOR UPDATE
        `, [reportId]);

        if (!rows.length) fail("REPORT_NOT_FOUND");

        const report = rows[0];

        if (
            report.reporterId === userId ||
            report.ownerId === userId
        ) {
            fail("REPORT_SELF_MODERATION");
        }

        let status;

        if (action === "review") {
            if (report.status !== "pending") invalid();
            status = "under_review";
        } else {
            if (role !== "admin") {
                fail("PUBLICATION_MODERATION_FORBIDDEN");
            }

            if (!["pending","under_review"].includes(
                report.status
            )) invalid();

            status = action === "resolve"
                ? "resolved" : "dismissed";
        }

        await connection.execute(`
            UPDATE literary_reports
            SET status = ?,
                reviewed_by = ?,
                resolution = ?,
                reviewed_at = UTC_TIMESTAMP()
            WHERE id = ?
        `, [status, userId, reason, reportId]);

        await writeLog(connection, {
            actorId: userId,
            postId: report.postId,
            commentId: report.commentId,
            reportId,
            action,
            reason
        });

        return { reportId, status };
    });
}

async function moderateContent(userId, targetId, type, input) {
    checkIds(userId, targetId);

    if (!validBody(input, ["action", "reason"])) invalid();

    if (!["post", "comment"].includes(type)) invalid();

    const action = input.action;
    const reason = text(input.reason, 1000);

    if (!["hide", "restore"].includes(action)) invalid();

    const table = type === "post"
        ? "literary_posts"
        : "literary_comments";

    const visibleStatus = type === "post"
        ? "published" : "active";

    return transaction(async connection => {
        const role = await requireModerator(
            connection, userId
        );

        if (role !== "admin") {
            fail("PUBLICATION_MODERATION_FORBIDDEN");
        }

        const [rows] = await connection.execute(`
            SELECT
                CAST(user_id AS CHAR) AS ownerId,
                status
            FROM ${table}
            WHERE id = ?
            FOR UPDATE
        `, [targetId]);

        if (!rows.length) {
            fail("LIBRARY_STORY_NOT_FOUND");
        }

        const target = rows[0];

        if (target.ownerId === userId) {
            fail("PUBLICATION_SELF_MODERATION");
        }

        const expected = action === "hide"
            ? visibleStatus : "hidden";

        if (target.status !== expected) invalid();

        const status = action === "hide"
            ? "hidden" : visibleStatus;

        await connection.execute(`
            UPDATE ${table}
            SET status = ?
            WHERE id = ?
        `, [status, targetId]);

        await writeLog(connection, {
            actorId: userId,
            postId: type === "post" ? targetId : null,
            commentId: type === "comment" ? targetId : null,
            action,
            reason
        });

        return { targetId, type, status };
    });
}

async function listModerationHistory(userId, pageInput) {
    const page = validatePage(pageInput);

    if (!page) invalid();

    return transaction(async connection => {
        await requireModerator(connection, userId);

        const [rows] = await connection.execute(`
            SELECT
                CAST(id AS CHAR) AS logId,
                CAST(actor_id AS CHAR) AS actorId,
                CAST(post_id AS CHAR) AS postId,
                CAST(comment_id AS CHAR) AS commentId,
                CAST(report_id AS CHAR) AS reportId,
                action,
                reason,
                created_at AS createdAt
            FROM literary_moderation_logs
            ORDER BY id DESC
            LIMIT 21 OFFSET ?
        `, [(page - 1) * 20]);

        return {
            page,
            pageSize: 20,
            hasMore: rows.length > 20,
            logs: rows.slice(0, 20)
        };
    });
}

module.exports = {
    submitReport,
    listReports,
    reviewReport,
    moderateContent,
    listModerationHistory
};
