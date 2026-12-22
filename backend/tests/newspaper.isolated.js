"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

if (
    process.env.NODE_ENV !== "test" ||
    process.env.DB_NAME !== "prologue_test_db" ||
    process.env.DB_USER !== "prologue_test_app" ||
    process.env.DB_HOST !== "localhost"
) {
    throw new Error("Unsafe newspaper test environment");
}

process.env.ENABLE_NEWSPAPER_SCHEDULER = "false";
process.env.ENABLE_ACCOUNT_CLEANUP = "false";
process.env.ENABLE_PERMANENT_DELETION = "false";
process.env.ENABLE_MEDIA_CLEANUP = "false";

const pool = require("../config/db");

const admin = require("../models/newspaperAdminModel");
const submissions = require("../models/newspaperSubmissionModel");
const publication = require("../models/newspaperPublicationModel");
const publicModel = require("../models/newspaperPublicModel");
const media = require("../models/newspaperMediaModel");

const users = [];
const issues = [];
const contributionIds = [];

let adminId;
let memberId;
let otherId;
let issueId;
let articleId;
let submissionId;
let rejectedId;

const suffix = crypto.randomBytes(6).toString("hex");

const issueBody = {
    title: "Newspaper test " + suffix,
    issueDate: "2099-12-25",
    editorsNote: "Integration test"
};

const articleBody = {
    title: "Literary News",
    content: "Original newspaper article.",
    category: "literary_news",
    authorName: "Editorial Team",
    displayOrder: 1
};

const submissionBody = {
    title: "Member Poem",
    content: "An original literary contribution.",
    category: "poetry"
};

const coverReference =
    "prologue/newspaper/covers/" + crypto.randomUUID();

async function createUser(role, label) {
    const [result] = await pool.execute(`
        INSERT INTO users (
            full_name,
            username,
            email,
            password_hash,
            role_id,
            status,
            email_verified_at
        )
        SELECT ?, ?, ?, ?, id, 'active', UTC_TIMESTAMP()
        FROM roles
        WHERE name = ?
    `, [
        "Newspaper " + label,
        "np_" + label + "_" + suffix,
        "np_" + label + "_" + suffix + "@example.invalid",
        "unused-test-password-hash",
        role
    ]);

    assert.equal(result.affectedRows, 1);

    const id = String(result.insertId);
    users.push(id);

    return id;
}

test.before(async () => {
    const [rows] = await pool.query(`
        SELECT DATABASE() AS db,
               CURRENT_USER() AS account
    `);

    assert.equal(rows[0].db, "prologue_test_db");
    assert.equal(
        rows[0].account,
        "prologue_test_app@localhost"
    );

    adminId = await createUser("admin", "admin");
    memberId = await createUser("user", "member");
    otherId = await createUser("user", "other");
});

test.after(async () => {
    if (httpServer) {
        await new Promise(resolve => {
            httpServer.close(resolve);
            httpServer.closeAllConnections();
        });
    }

    for (const id of users) {
        await pool.execute(
            "DELETE FROM user_sessions WHERE user_id = ?",
            [id]
        );
    }
    try {
        for (const id of issues) {
            await pool.execute(
                "DELETE FROM newspaper_articles WHERE issue_id = ?",
                [id]
            );

            await pool.execute(
                "DELETE FROM newspaper_issues WHERE id = ?",
                [id]
            );
        }

        for (const id of contributionIds) {
            await pool.execute(
                "DELETE FROM newspaper_submissions WHERE id = ?",
                [id]
            );
        }

        for (const id of users) {
            await pool.execute(
                "DELETE FROM users WHERE id = ?",
                [id]
            );
        }
    } finally {
        await pool.end();
    }
});

test("Normal member cannot create official issue", async () => {
    await assert.rejects(
        admin.createIssue(memberId, issueBody),
        { code: "NEWSPAPER_FORBIDDEN" }
    );
});

test("Admin creates draft issue", async () => {
    const result = await admin.createIssue(
        adminId, issueBody
    );

    issueId = result.issueId;
    issues.push(issueId);

    assert.equal(result.status, "draft");
});

test("Duplicate issue date is rejected", async () => {
    await assert.rejects(
        admin.createIssue(adminId, issueBody),
        { code: "ER_DUP_ENTRY" }
    );
});

test("Draft issue is hidden from public", async () => {
    await assert.rejects(
        publicModel.getIssue(issueId),
        { code: "NEWSPAPER_ISSUE_NOT_FOUND" }
    );
});

test("Empty issue cannot be published", async () => {
    await assert.rejects(
        publication.publishIssue(adminId, issueId),
        { code: "NEWSPAPER_EMPTY_ISSUE" }
    );
});

test("Admin updates draft issue", async () => {
    const result = await admin.updateIssue(
        adminId,
        issueId,
        {
            ...issueBody,
            editorsNote: "Updated editorial note"
        }
    );

    assert.equal(result.updated, true);
});

test("Admin adds official article", async () => {
    const result = await admin.createArticle(
        adminId, issueId, articleBody
    );

    articleId = result.articleId;

    assert.equal(result.issueId, issueId);
});

test("Draft article is hidden from public", async () => {
    await assert.rejects(
        publicModel.getArticle(articleId),
        { code: "NEWSPAPER_ARTICLE_NOT_FOUND" }
    );
});

test("Admin updates official article", async () => {
    const result = await admin.updateArticle(
        adminId,
        articleId,
        {
            ...articleBody,
            title: "Updated Literary News"
        }
    );

    assert.equal(result.updated, true);
});

test("Member creates pending submission", async () => {
    const result = await submissions.createSubmission(
        memberId, submissionBody
    );

    submissionId = result.submissionId;
    contributionIds.push(submissionId);

    assert.equal(result.status, "pending");
});

test("Member reads own submission", async () => {
    const result = await submissions.getSubmission(
        submissionId, memberId
    );

    assert.equal(result.status, "pending");
    assert.equal(result.authorName, "Newspaper member");
});

test("Another member cannot read private submission", async () => {
    await assert.rejects(
        submissions.getSubmission(submissionId, otherId),
        { code: "NEWSPAPER_SUBMISSION_NOT_FOUND" }
    );
});

test("Member submission list is owner scoped", async () => {
    const result = await submissions.listSubmissions({
        userId: otherId
    });

    assert.equal(
        result.submissions.some(
            row => row.submissionId === submissionId
        ),
        false
    );
});

test("Member cannot approve submission", async () => {
    await assert.rejects(
        submissions.reviewSubmission(
            memberId,
            submissionId,
            { status: "approved" }
        ),
        { code: "NEWSPAPER_FORBIDDEN" }
    );
});

test("Pending submission cannot enter newspaper", async () => {
    await assert.rejects(
        submissions.includeSubmission(
            adminId, issueId, submissionId, {}
        ),
        { code: "NEWSPAPER_INVALID_STATE" }
    );
});

test("Admin approves submission", async () => {
    const result = await submissions.reviewSubmission(
        adminId,
        submissionId,
        { status: "approved" }
    );

    assert.equal(result.status, "approved");
});

test("Approved submission cannot be reviewed again", async () => {
    await assert.rejects(
        submissions.reviewSubmission(
            adminId,
            submissionId,
            {
                status: "rejected",
                reviewNote: "Second review"
            }
        ),
        { code: "NEWSPAPER_INVALID_STATE" }
    );
});

test("Admin includes approved contribution", async () => {
    const result = await submissions.includeSubmission(
        adminId,
        issueId,
        submissionId,
        { displayOrder: 2 }
    );

    assert.equal(result.submissionId, submissionId);
});

test("Duplicate contribution placement is rejected", async () => {
    await assert.rejects(
        submissions.includeSubmission(
            adminId, issueId, submissionId, {}
        ),
        { code: "NEWSPAPER_RESOURCE_CONFLICT" }
    );
});

test("Rejected submission cannot be included", async () => {
    const created = await submissions.createSubmission(
        memberId,
        {
            ...submissionBody,
            title: "Rejected contribution"
        }
    );

    rejectedId = created.submissionId;
    contributionIds.push(rejectedId);

    await submissions.reviewSubmission(
        adminId,
        rejectedId,
        {
            status: "rejected",
            reviewNote: "Outside issue theme"
        }
    );

    await assert.rejects(
        submissions.includeSubmission(
            adminId, issueId, rejectedId, {}
        ),
        { code: "NEWSPAPER_INVALID_STATE" }
    );
});

test("Admin can save protected cover reference", async () => {
    const result = await media.replaceMedia(
        adminId,
        issueId,
        "cover",
        coverReference
    );

    assert.equal(result.previousReference, null);
});

test("Draft cover is inaccessible publicly", async () => {
    await assert.rejects(
        media.getMedia(issueId, "cover"),
        { code: "NEWSPAPER_MEDIA_NOT_FOUND" }
    );
});

test("Admin can access draft cover reference", async () => {
    assert.equal(
        await media.getMedia(issueId, "cover", adminId),
        coverReference
    );
});

test("Member cannot replace newspaper media", async () => {
    await assert.rejects(
        media.replaceMedia(
            memberId, issueId, "cover", null
        ),
        { code: "NEWSPAPER_FORBIDDEN" }
    );
});

test("Past publication schedule is rejected", async () => {
    await assert.rejects(
        publication.scheduleIssue(
            adminId,
            issueId,
            { scheduledAt: "2000-01-01T00:00:00Z" }
        ),
        { code: "INVALID_NEWSPAPER_INPUT" }
    );
});

test("Admin schedules newspaper", async () => {
    const result = await publication.scheduleIssue(
        adminId,
        issueId,
        { scheduledAt: "2099-12-25T00:00:00Z" }
    );

    assert.equal(result.status, "scheduled");
});

test("Scheduled issue remains hidden", async () => {
    await assert.rejects(
        publicModel.getIssue(issueId),
        { code: "NEWSPAPER_ISSUE_NOT_FOUND" }
    );
});

test("Scheduled issue cannot be edited", async () => {
    await assert.rejects(
        admin.updateIssue(adminId, issueId, issueBody),
        { code: "NEWSPAPER_INVALID_STATE" }
    );
});

test("Admin cancels publication schedule", async () => {
    const result = await publication.cancelSchedule(
        adminId, issueId
    );

    assert.equal(result.status, "draft");
});

test("Member cannot publish official newspaper", async () => {
    await assert.rejects(
        publication.publishIssue(memberId, issueId),
        { code: "NEWSPAPER_FORBIDDEN" }
    );
});

test("Admin publishes newspaper", async () => {
    const result = await publication.publishIssue(
        adminId, issueId
    );

    assert.equal(result.status, "published");
});

test("Published newspaper is publicly readable", async () => {
    const result = await publicModel.getIssue(issueId);

    assert.equal(result.issue.status, "published");
    assert.equal(result.articles.length, 2);

    assert.equal(
        result.issue.coverImageUrl,
        "/api/newspaper/issues/" + issueId + "/media/cover"
    );
});

test("Published article is publicly readable", async () => {
    const result = await publicModel.getArticle(articleId);

    assert.equal(result.title, "Updated Literary News");
    assert.equal(result.content, articleBody.content);

    assert.equal(
        Object.hasOwn(result, "reviewNote"),
        false
    );
});

test("Published cover reference is accessible", async () => {
    assert.equal(
        await media.getMedia(issueId, "cover"),
        coverReference
    );
});

test("Published article cannot be modified", async () => {
    await assert.rejects(
        admin.updateArticle(adminId, articleId, articleBody),
        { code: "NEWSPAPER_INVALID_STATE" }
    );
});

test("Published article cannot be deleted", async () => {
    await assert.rejects(
        admin.deleteArticle(adminId, articleId),
        { code: "NEWSPAPER_INVALID_STATE" }
    );
});

test("Published media cannot be removed", async () => {
    await assert.rejects(
        media.replaceMedia(adminId, issueId, "cover", null),
        { code: "NEWSPAPER_INVALID_STATE" }
    );
});

test("Admin archives published issue", async () => {
    const result = await publication.archiveIssue(
        adminId, issueId
    );

    assert.equal(result.status, "archived");
});

test("Archived newspaper remains publicly readable", async () => {
    const result = await publicModel.getIssue(issueId);

    assert.equal(result.issue.status, "archived");
    assert.equal(result.articles.length, 2);
});

test("Archived issue cannot be published again", async () => {
    await assert.rejects(
        publication.publishIssue(adminId, issueId),
        { code: "NEWSPAPER_INVALID_STATE" }
    );
});

test("Archived issue appears in public archive", async () => {
    const result = await publicModel.listIssues(
        "1", "archived"
    );

    assert.equal(
        result.issues.some(row => row.issueId === issueId),
        true
    );
});

// HTTP_NEWSPAPER_TESTS

const app = require("../server");

const {
    createSession
} = require("../models/sessionModel");

const {
    generateToken
} = require("../utils/tokenUtils");

const {
    COOKIE_NAME
} = require("../utils/cookieUtils");

let httpServer;
let baseUrl;
let adminCookie;
let memberCookie;
let otherCookie;
let scheduledIssueId;
let scheduledArticleId;

async function createCookie(userId) {
    const [rows] = await pool.execute(
        "SELECT email FROM users WHERE id = ?",
        [userId]
    );

    assert.equal(rows.length, 1);

    const sessionId = await createSession(
        userId,
        "unused-test-password-hash",
        "Newspaper integration test",
        rows[0].email
    );

    assert.ok(sessionId, "Test session creation failed");

    return COOKIE_NAME + "=" +
        generateToken(userId, sessionId);
}

async function request(path, options = {}) {
    const headers = {
        Origin: process.env.FRONTEND_URL
    };

    if (options.cookie) {
        headers.Cookie = options.cookie;
    }

    if (options.body !== undefined) {
        headers["Content-Type"] = "application/json";
    }

    return fetch(baseUrl + "/api/newspaper" + path, {
        method: options.method || "GET",
        headers,
        body: options.body === undefined
            ? undefined
            : JSON.stringify(options.body),
        redirect: "manual"
    });
}

test("Start isolated newspaper HTTP server", async () => {
    httpServer = await new Promise((resolve, reject) => {
        const server = app.listen(0, "127.0.0.1", () => {
            resolve(server);
        });

        server.once("error", reject);
    });

    baseUrl = "http://127.0.0.1:" +
        httpServer.address().port;
});

test("Create authenticated newspaper test sessions", async () => {
    adminCookie = await createCookie(adminId);
    memberCookie = await createCookie(memberId);
    otherCookie = await createCookie(otherId);
});

test("HTTP guest cannot access admin issues", async () => {
    const response = await request("/admin/issues");

    assert.equal(response.status, 401);
});

test("HTTP member cannot access admin issues", async () => {
    const response = await request("/admin/issues", {
        cookie: memberCookie
    });

    assert.equal(response.status, 403);
});

test("HTTP admin can access official issues", async () => {
    const response = await request("/admin/issues", {
        cookie: adminCookie
    });

    assert.equal(response.status, 200);
});

test("HTTP guest cannot submit literary work", async () => {
    const response = await request("/submissions", {
        method: "POST",
        body: submissionBody
    });

    assert.equal(response.status, 401);
});

test("HTTP member reads own submission", async () => {
    const response = await request(
        "/submissions/mine/" + submissionId,
        { cookie: memberCookie }
    );

    assert.equal(response.status, 200);

    const body = await response.json();

    assert.equal(body.submissionId, submissionId);
});

test("HTTP member cannot read another submission", async () => {
    const response = await request(
        "/submissions/mine/" + submissionId,
        { cookie: otherCookie }
    );

    assert.equal(response.status, 404);
});

test("HTTP member cannot review submissions", async () => {
    const response = await request(
        "/admin/submissions/" + submissionId + "/review",
        {
            method: "PATCH",
            cookie: memberCookie,
            body: { status: "approved" }
        }
    );

    assert.equal(response.status, 403);
});

test("HTTP guest can read archived newspaper", async () => {
    const response = await request("/issues/" + issueId);

    assert.equal(response.status, 200);

    const body = await response.json();

    assert.equal(body.issue.status, "archived");
});

test("HTTP guest can read published article", async () => {
    const response = await request(
        "/articles/" + articleId
    );

    assert.equal(response.status, 200);

    const body = await response.json();

    assert.equal(body.content, articleBody.content);
    assert.equal(Object.hasOwn(body, "reviewNote"), false);
    assert.equal(Object.hasOwn(body, "userId"), false);
});

test("HTTP admin creates second newspaper issue", async () => {
    const response = await request("/admin/issues", {
        method: "POST",
        cookie: adminCookie,
        body: {
            ...issueBody,
            issueDate: "2099-12-26"
        }
    });

    assert.equal(response.status, 201);

    const body = await response.json();

    scheduledIssueId = body.issueId;
    issues.push(scheduledIssueId);
});

test("HTTP guest cannot read draft newspaper", async () => {
    const response = await request(
        "/issues/" + scheduledIssueId
    );

    assert.equal(response.status, 404);
});

test("HTTP admin creates article in second issue", async () => {
    const response = await request(
        "/admin/issues/" + scheduledIssueId + "/articles",
        {
            method: "POST",
            cookie: adminCookie,
            body: articleBody
        }
    );

    assert.equal(response.status, 201);

    const body = await response.json();

    scheduledArticleId = body.articleId;
});

test("HTTP guest cannot read draft article", async () => {
    const response = await request(
        "/articles/" + scheduledArticleId
    );

    assert.equal(response.status, 404);
});

test("HTTP admin schedules second issue", async () => {
    const response = await request(
        "/admin/issues/" + scheduledIssueId + "/schedule",
        {
            method: "PATCH",
            cookie: adminCookie,
            body: {
                scheduledAt: "2099-12-26T00:00:00Z"
            }
        }
    );

    assert.equal(response.status, 200);
});

test("Future scheduled issue is not published early", async () => {
    await publication.publishDueIssues();

    const result = await admin.getIssue(
        scheduledIssueId
    );

    assert.equal(result.issue.status, "scheduled");
});

test("Automatic publication processes due issue", async () => {
    await pool.execute(`
        UPDATE newspaper_issues
        SET scheduled_at =
            UTC_TIMESTAMP() - INTERVAL 1 MINUTE
        WHERE id = ?
          AND status = 'scheduled'
    `, [scheduledIssueId]);

    await publication.publishDueIssues();

    const result = await publicModel.getIssue(
        scheduledIssueId
    );

    assert.equal(result.issue.status, "published");
});

test("Automatic publication is safe to repeat", async () => {
    const before = await publicModel.getIssue(
        scheduledIssueId
    );

    await publication.publishDueIssues();

    const after = await publicModel.getIssue(
        scheduledIssueId
    );

    assert.deepEqual(
        before.issue.publishedAt,
        after.issue.publishedAt
    );
});

test("HTTP automatically published issue is readable", async () => {
    const response = await request(
        "/issues/" + scheduledIssueId
    );

    assert.equal(response.status, 200);
});

test("HTTP guest cannot access admin media", async () => {
    const response = await request(
        "/admin/issues/" + issueId + "/media/cover"
    );

    assert.equal(response.status, 401);
});

test("HTTP member cannot remove newspaper media", async () => {
    const response = await request(
        "/admin/issues/" + issueId + "/media/cover",
        {
            method: "DELETE",
            cookie: memberCookie
        }
    );

    assert.equal(response.status, 403);
});

