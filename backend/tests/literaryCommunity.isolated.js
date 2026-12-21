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
    throw new Error("Unsafe test database configuration");
}

const pool = require("../config/db");
const posts = require("../models/literaryPostModel");
const engagement = require("../models/literaryEngagementModel");
const comments = require("../models/literaryCommentModel");
const follows = require("../models/userFollowModel");
const challenges = require("../models/literaryChallengeModel");
const moderation = require("../models/literaryModerationModel");

const fixtures = [];

let safe = false;
let author;
let reader;
let admin;
let moderator;
let postId;
let commentId;
let reportId;
let challengeId;

const input = {
    section: "writer",
    title: "Integration Test Story",
    content: "A reader discovers a wonderful library.",
    visibility: "public"
};

async function createUser(role = "user") {
    const username = "lit_" + crypto.randomBytes(8).toString("hex");
    const email = username + "@example.invalid";

    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        await connection.execute(`
            INSERT INTO users (
                role_id, full_name, username,
                email, password_hash, email_verified_at
            )
            VALUES (
                (SELECT id FROM roles WHERE name = ?),
                ?, ?, ?, ?, UTC_TIMESTAMP()
            )
        `, [
            role, username, username,
            email, "unused-test-password-hash"
        ]);

        const [rows] = await connection.query(`
            SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id
        `);

        const id = rows[0].id;

        await connection.execute(`
            INSERT INTO profiles (user_id, display_name, is_public)
            VALUES (?, ?, TRUE)
        `, [id, username]);

        await connection.commit();

        fixtures.push({ id, username, email });

        return id;
    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
}

test.before(async () => {
    const [rows] = await pool.query(`
        SELECT DATABASE() AS db,
               CURRENT_USER() AS account
    `);

    assert.equal(rows[0].db, "prologue_test_db");
    assert.equal(rows[0].account, "prologue_test_app@localhost");

    safe = true;

    author = await createUser();
    reader = await createUser();
    admin = await createUser("admin");
    moderator = await createUser("moderator");
});

test("Categories are available", async () => {
    const result = await posts.listCategories();
    assert.ok(result.length >= 10);
});

test("Create writer draft", async () => {
    const result = await posts.createPost(author, input);
    postId = result.postId;
    assert.equal(result.status, "draft");
});

test("Draft is private to its author", async () => {
    await assert.rejects(
        posts.getPost(reader, postId),
        { code: "LIBRARY_STORY_NOT_FOUND" }
    );
});

test("Author can retrieve draft", async () => {
    const result = await posts.getPost(author, postId);
    assert.equal(result.status, "draft");
});

test("Another user cannot edit draft", async () => {
    await assert.rejects(
        posts.updatePost(reader, postId, input),
        { code: "LIBRARY_STORY_NOT_FOUND" }
    );
});

test("Author can edit draft", async () => {
    const result = await posts.updatePost(author, postId, {
        ...input,
        title: "Updated Integration Story"
    });

    assert.equal(result.title, "Updated Integration Story");
});

test("Invalid visibility rejected", async () => {
    await assert.rejects(
        posts.createPost(author, {
            ...input,
            visibility: "invalid"
        }),
        { code: "INVALID_PUBLICATION_INPUT" }
    );
});

test("Draft cannot receive likes", async () => {
    await assert.rejects(
        engagement.setLike(reader, postId, true),
        { code: "LIBRARY_STORY_NOT_FOUND" }
    );
});

test("Author publishes post", async () => {
    const result = await posts.publishPost(author, postId);
    assert.equal(result.status, "published");
});

test("Published post is accessible", async () => {
    const result = await posts.getPost(reader, postId);
    assert.equal(result.postId, postId);
});

test("Like is idempotent", async () => {
    await engagement.setLike(reader, postId, true);
    await engagement.setLike(reader, postId, true);

    const result = await engagement.getEngagement(reader, postId);

    assert.equal(result.likeCount, 1);
    assert.equal(result.liked, true);
});

test("Unlike removes like", async () => {
    await engagement.setLike(reader, postId, false);

    const result = await engagement.getEngagement(reader, postId);

    assert.equal(result.likeCount, 0);
    assert.equal(result.liked, false);
});

test("Bookmark is idempotent", async () => {
    await engagement.setBookmark(reader, postId, true);
    await engagement.setBookmark(reader, postId, true);

    const result = await engagement.listBookmarks(reader);

    assert.equal(
        result.posts.filter(p => p.postId === postId).length,
        1
    );
});

test("Tags are normalized and deduplicated", async () => {
    const result = await engagement.setTags(
        author, postId, ["#Reading", "reading", "Books"]
    );

    assert.deepEqual(result.tags, ["books", "reading"]);
});

test("Saved tags can be retrieved", async () => {
    const result = await engagement.getTags(reader, postId);

    assert.deepEqual(result.tags, ["books", "reading"]);
});

test("Reader cannot change author's tags", async () => {
    await assert.rejects(
        engagement.setTags(reader, postId, ["test"]),
        { code: "LIBRARY_STORY_NOT_FOUND" }
    );
});

test("Create comment", async () => {
    const result = await comments.createComment(
        reader, postId, { content: "Wonderful story!" }
    );

    commentId = result.commentId;
    assert.equal(result.status, "active");
});

test("Comment appears in list", async () => {
    const result = await comments.listComments(reader, postId);

    assert.ok(
        result.comments.some(c => c.commentId === commentId)
    );
});

test("Comment owner can edit", async () => {
    const result = await comments.updateComment(
        reader, postId, commentId,
        { content: "Excellent story!" }
    );

    assert.equal(result.content, "Excellent story!");
});

test("Another user cannot edit comment", async () => {
    await assert.rejects(
        comments.updateComment(
            author, postId, commentId,
            { content: "Unauthorized edit" }
        ),
        { code: "LIBRARY_STORY_NOT_FOUND" }
    );
});

test("Self-follow is rejected", async () => {
    await assert.rejects(
        follows.setFollow(reader, reader, true),
        { code: "INVALID_PUBLICATION_INPUT" }
    );
});

test("Follow public profile", async () => {
    const result = await follows.setFollow(reader, author, true);
    assert.equal(result.following, true);
});

test("Followers-only post accessible to follower", async () => {
    await posts.updatePost(author, postId, {
        ...input,
        visibility: "followers"
    });

    const result = await posts.getPost(reader, postId);
    assert.equal(result.visibility, "followers");
});

test("Non-follower cannot access followers-only post", async () => {
    await assert.rejects(
        posts.getPost(moderator, postId),
        { code: "LIBRARY_STORY_NOT_FOUND" }
    );
});

test("Unfollowing removes followers-only access", async () => {
    await follows.setFollow(reader, author, false);

    await assert.rejects(
        posts.getPost(reader, postId),
        { code: "LIBRARY_STORY_NOT_FOUND" }
    );
});

test("Private profile blocks new follows", async () => {
    await pool.execute(`
        UPDATE profiles
        SET is_public = FALSE
        WHERE user_id = ?
    `, [author]);

    try {
        await assert.rejects(
            follows.setFollow(reader, author, true),
            { code: "LIBRARY_STORY_NOT_FOUND" }
        );
    } finally {
        await pool.execute(`
            UPDATE profiles
            SET is_public = TRUE
            WHERE user_id = ?
        `, [author]);
    }
});

test("Private post blocks other readers", async () => {
    await posts.updatePost(author, postId, {
        ...input,
        visibility: "private"
    });

    await assert.rejects(
        posts.getPost(reader, postId),
        { code: "LIBRARY_STORY_NOT_FOUND" }
    );

    await posts.updatePost(author, postId, input);
});

test("Ordinary reader cannot feature posts", async () => {
    await assert.rejects(
        challenges.setFeatured(reader, postId, {}),
        { code: "PUBLICATION_MODERATION_FORBIDDEN" }
    );
});

test("Admin can feature writer post", async () => {
    await challenges.setFeatured(admin, postId, {
        displayOrder: 1
    });

    const result = await challenges.listFeatured();

    assert.ok(result.some(p => p.postId === postId));
});

test("Admin creates writing challenge", async () => {
    const now = Date.now();

    const format = value =>
        new Date(value).toISOString().replace(/\.\d{3}Z$/, "Z");

    const result = await challenges.createChallenge(admin, {
        title: "Integration Writing Challenge",
        description: "Temporary automated test challenge.",
        startsAt: format(now - 3600000),
        endsAt: format(now + 3600000)
    });

    challengeId = result.challengeId;
    assert.equal(result.status, "draft");
});

test("Admin publishes challenge", async () => {
    const result = await challenges.setChallengeStatus(
        admin, challengeId, { status: "published" }
    );

    assert.equal(result.status, "published");
});

test("Author submits challenge entry", async () => {
    const result = await challenges.submitEntry(
        author, challengeId, { postId }
    );

    assert.equal(result.submitted, true);
});

test("Reader reports post", async () => {
    const result = await moderation.submitReport(
        reader, postId, {
            reason: "spam",
            description: "Temporary test report"
        }
    );

    reportId = result.reportId;
    assert.equal(result.status, "pending");
});

test("Duplicate unresolved report is prevented", async () => {
    const result = await moderation.submitReport(
        reader, postId, {
            reason: "spam",
            description: "Duplicate test report"
        }
    );

    assert.equal(result.reportId, reportId);
    assert.equal(result.alreadyReported, true);
});

test("Ordinary user cannot list reports", async () => {
    await assert.rejects(
        moderation.listReports(reader),
        { code: "PUBLICATION_MODERATION_FORBIDDEN" }
    );
});

test("Moderator begins review", async () => {
    const result = await moderation.reviewReport(
        moderator, reportId, {
            action: "review",
            reason: "Reviewing test report"
        }
    );

    assert.equal(result.status, "under_review");
});

test("Moderator cannot resolve report", async () => {
    await assert.rejects(
        moderation.reviewReport(moderator, reportId, {
            action: "resolve",
            reason: "Unauthorized resolution"
        }),
        { code: "PUBLICATION_MODERATION_FORBIDDEN" }
    );
});

test("Admin resolves report", async () => {
    const result = await moderation.reviewReport(
        admin, reportId, {
            action: "resolve",
            reason: "Test review completed"
        }
    );

    assert.equal(result.status, "resolved");
});

test("Admin hides post", async () => {
    const result = await moderation.moderateContent(
        admin, postId, "post", {
            action: "hide",
            reason: "Temporary test moderation"
        }
    );

    assert.equal(result.status, "hidden");
});

test("Hidden post is inaccessible", async () => {
    await assert.rejects(
        posts.getPost(reader, postId),
        { code: "LIBRARY_STORY_NOT_FOUND" }
    );
});

test("Hidden post excluded from featured writings", async () => {
    const result = await challenges.listFeatured();

    assert.ok(!result.some(p => p.postId === postId));
});

test("Admin restores post", async () => {
    const result = await moderation.moderateContent(
        admin, postId, "post", {
            action: "restore",
            reason: "Test moderation completed"
        }
    );

    assert.equal(result.status, "published");
});

test("Comment owner deletes comment", async () => {
    const result = await comments.deleteComment(
        reader, postId, commentId
    );

    assert.equal(result.status, "deleted");
});

test("Author deletes post", async () => {
    const result = await posts.deletePost(author, postId);

    assert.equal(result.status, "deleted");
});

test("Deleted post cannot be retrieved", async () => {
    await assert.rejects(
        posts.getPost(author, postId),
        { code: "LIBRARY_STORY_NOT_FOUND" }
    );
});

test("Profile writings privacy is enforced", async () => {
    const draft = await posts.createPost(author, input);
    const id = draft.postId;

    await posts.publishPost(author, id);

    try {
        await pool.execute(`
            UPDATE profiles
            SET is_public = TRUE,
                show_writing_activity = TRUE
            WHERE user_id = ?
        `, [author]);

        let result = await posts.listProfileWritings(reader, author);

        assert.ok(result.posts.some(p => p.postId === id));

        await pool.execute(`
            UPDATE profiles
            SET show_writing_activity = FALSE
            WHERE user_id = ?
        `, [author]);

        result = await posts.listProfileWritings(reader, author);

        assert.equal(result.posts.length, 0);

        result = await posts.listProfileWritings(author, author);

        assert.ok(result.posts.some(p => p.postId === id));

        await pool.execute(`
            UPDATE profiles
            SET is_public = FALSE,
                show_writing_activity = TRUE
            WHERE user_id = ?
        `, [author]);

        result = await posts.listProfileWritings(reader, author);

        assert.equal(result.posts.length, 0);

        await pool.execute(`
            UPDATE profiles
            SET is_public = TRUE
            WHERE user_id = ?
        `, [author]);

        await posts.updatePost(author, id, {
            ...input,
            visibility: "private"
        });

        result = await posts.listProfileWritings(reader, author);

        assert.equal(result.posts.length, 0);

    } finally {
        await pool.execute(`
            UPDATE profiles
            SET is_public = TRUE,
                show_writing_activity = TRUE
            WHERE user_id = ?
        `, [author]);

        await posts.deletePost(author, id);
    }
});

test("Authenticated literary HTTP integration", async () => {
    const app = require("../server");

    const { createSession } = require("../models/sessionModel");
    const { generateToken } = require("../utils/tokenUtils");
    const { COOKIE_NAME } = require("../utils/cookieUtils");

    async function cookieFor(userId) {
        const fixture = fixtures.find(f => f.id === userId);

        assert.ok(fixture);

        const sessionId = await createSession(
            userId,
            "unused-test-password-hash",
            "Literary API Test",
            fixture.email
        );

        return COOKIE_NAME + "=" +
            generateToken(userId, sessionId);
    }

    const authorCookie = await cookieFor(author);
    const readerCookie = await cookieFor(reader);
    const adminCookie = await cookieFor(admin);

    const server = await new Promise((resolve, reject) => {
        const instance = app.listen(0, "127.0.0.1", () => {
            resolve(instance);
        });

        instance.once("error", reject);
    });

    const base = "http://127.0.0.1:" +
        server.address().port + "/api/literary";

    async function request(path, cookie, method = "GET", body) {
        const headers = {
            Origin: process.env.FRONTEND_URL
        };

        if (cookie) headers.Cookie = cookie;

        if (body !== undefined) {
            headers["Content-Type"] = "application/json";
        }

        const response = await fetch(base + path, {
            method,
            headers,
            body: body === undefined
                ? undefined
                : JSON.stringify(body)
        });

        return {
            status: response.status,
            body: await response.json()
        };
    }

    try {
        let response = await request("/feed");

        assert.equal(response.status, 401);

        response = await request("/categories", readerCookie);

        assert.equal(response.status, 200);

        response = await request("/feed", readerCookie);

        assert.equal(response.status, 200);

        response = await request(
            "/admin/challenges", readerCookie
        );

        assert.equal(response.status, 403);

        response = await request(
            "/admin/challenges", adminCookie
        );

        assert.equal(response.status, 200);

        response = await request(
            "/posts", authorCookie, "POST", input
        );

        assert.equal(response.status, 201);

        const id = response.body.postId;

        assert.ok(id);

        response = await request(
            "/posts/" + id, readerCookie
        );

        assert.equal(response.status, 404);

        response = await request(
            "/posts/" + id + "/publish",
            authorCookie,
            "POST",
            {}
        );

        assert.equal(response.status, 200);

        response = await request(
            "/posts/" + id, readerCookie
        );

        assert.equal(response.status, 200);

        response = await request(
            "/posts/" + id + "/like",
            readerCookie,
            "PUT",
            {}
        );

        assert.equal(response.status, 200);

        response = await request(
            "/posts/" + id + "/engagement",
            readerCookie
        );

        assert.equal(response.status, 200);
        assert.equal(response.body.liked, true);

        response = await request(
            "/users/" + author + "/writings",
            readerCookie
        );

        assert.equal(response.status, 200);

        assert.ok(
            response.body.posts.some(p => p.postId === id)
        );

        response = await request(
            "/posts/" + id,
            authorCookie,
            "DELETE"
        );

        assert.equal(response.status, 200);

        response = await request(
            "/posts/" + id, readerCookie
        );

        assert.equal(response.status, 404);

    } finally {
        await new Promise(resolve => server.close(resolve));
    }
});

const gallery = require("../models/galleryModel");

const {
    validateCard
} = require("../validators/galleryValidator");

let galleryInput;
let galleryPostId;

test("Gallery templates are available", async () => {
    const templates = await gallery.listTemplates();

    assert.equal(templates.length, 6);
});

test("Gallery categories are available", async () => {
    const categories = await gallery.listCategories();

    assert.equal(categories.length, 4);

    galleryInput = {
        categoryId: categories[0].categoryId,
        templateId: "1",
        content: "Every page opens a new possibility.",
        caption: "A literary reflection",
        attribution: "Original writing",
        visibility: "public"
    };
});

test("Gallery rejects invalid colors", () => {
    assert.throws(() => validateCard({
        ...galleryInput,
        backgroundColor: "invalid"
    }), { code: "INVALID_PUBLICATION_INPUT" });
});

test("Gallery rejects unsupported fonts", () => {
    assert.throws(() => validateCard({
        ...galleryInput,
        fontFamily: "unsupported"
    }), { code: "INVALID_PUBLICATION_INPUT" });
});

test("Gallery rejects excessive card text", () => {
    assert.throws(() => validateCard({
        ...galleryInput,
        content: "a".repeat(3001)
    }), { code: "INVALID_PUBLICATION_INPUT" });
});

test("Gallery rejects invalid alignment", () => {
    assert.throws(() => validateCard({
        ...galleryInput,
        textAlignment: "invalid"
    }), { code: "INVALID_PUBLICATION_INPUT" });
});

test("Gallery rejects unknown templates", async () => {
    await assert.rejects(
        gallery.createCard(author, {
            ...galleryInput,
            templateId: "999999999"
        }),
        { code: "INVALID_PUBLICATION_INPUT" }
    );
});

test("Gallery rejects writer categories", async () => {
    await assert.rejects(
        gallery.createCard(author, {
            ...galleryInput,
            categoryId: "1"
        }),
        { code: "INVALID_PUBLICATION_INPUT" }
    );
});

test("Generic literary API cannot create incomplete cards", async () => {
    await assert.rejects(
        posts.createPost(author, {
            section: "gallery",
            content: "Incomplete card"
        }),
        { code: "INVALID_PUBLICATION_INPUT" }
    );
});

test("Gallery creates a private draft", async () => {
    const result = await gallery.createCard(
        author,
        galleryInput
    );

    galleryPostId = result.postId;

    assert.ok(galleryPostId);
    assert.equal(result.status, "draft");
});

test("Gallery owner can read draft", async () => {
    const result = await gallery.getCard(
        author,
        galleryPostId
    );

    assert.equal(result.status, "draft");
    assert.equal(result.backgroundColor, "#F5EBDD");
    assert.equal(result.caption, galleryInput.caption);
});

test("Gallery draft is inaccessible to other users", async () => {
    await assert.rejects(
        gallery.getCard(reader, galleryPostId),
        { code: "LIBRARY_STORY_NOT_FOUND" }
    );
});

test("Gallery owner can list personal cards", async () => {
    const result = await gallery.listCards(author, {}, true);

    assert.ok(
        result.cards.some(p => p.postId === galleryPostId)
    );
});

test("Gallery supports template customization", async () => {
    await gallery.updateCard(author, galleryPostId, {
        ...galleryInput,
        backgroundColor: "#123456",
        textColor: "#FFFFFF",
        fontFamily: "sans-serif",
        textAlignment: "left"
    });

    const result = await gallery.getCard(
        author,
        galleryPostId
    );

    assert.equal(result.backgroundColor, "#123456");
    assert.equal(result.textColor, "#FFFFFF");
    assert.equal(result.fontFamily, "sans-serif");
    assert.equal(result.textAlignment, "left");
});

test("Gallery prevents unauthorized editing", async () => {
    await assert.rejects(
        gallery.updateCard(reader, galleryPostId, galleryInput),
        { code: "LIBRARY_STORY_NOT_FOUND" }
    );
});

test("Gallery supports existing publishing system", async () => {
    await posts.publishPost(author, galleryPostId);

    const result = await gallery.getCard(
        reader,
        galleryPostId
    );

    assert.equal(result.status, "published");
});

test("Published gallery card appears in feed", async () => {
    const result = await gallery.listCards(reader);

    assert.ok(
        result.cards.some(p => p.postId === galleryPostId)
    );
});

test("Gallery supports shared likes", async () => {
    await engagement.setLike(reader, galleryPostId, true);

    const result = await engagement.getEngagement(
        reader,
        galleryPostId
    );

    assert.equal(result.liked, true);
});

test("Gallery supports shared bookmarks", async () => {
    await engagement.setBookmark(
        reader,
        galleryPostId,
        true
    );

    const result = await engagement.getEngagement(
        reader,
        galleryPostId
    );

    assert.equal(result.bookmarked, true);
});

test("Gallery supports shared comments", async () => {
    const result = await comments.createComment(
        reader,
        galleryPostId,
        { content: "Beautiful literary card." }
    );

    assert.ok(result.commentId);
});

test("Gallery supports shared tags", async () => {
    await engagement.setTags(
        author,
        galleryPostId,
        ["literature", "reflection"]
    );

    const result = await engagement.getTags(
        reader,
        galleryPostId
    );

    assert.ok(result.tags.includes("literature"));
});

test("Gallery supports administrator featuring", async () => {
    await challenges.setFeatured(
        admin,
        galleryPostId,
        { displayOrder: 0 }
    );

    const result = await gallery.listFeatured();

    assert.ok(
        result.some(p => p.postId === galleryPostId)
    );
});

test("Gallery enforces private card visibility", async () => {
    await gallery.updateCard(author, galleryPostId, {
        ...galleryInput,
        visibility: "private"
    });

    await assert.rejects(
        gallery.getCard(reader, galleryPostId),
        { code: "LIBRARY_STORY_NOT_FOUND" }
    );

    const featured = await gallery.listFeatured();

    assert.ok(
        !featured.some(p => p.postId === galleryPostId)
    );
});

test("Gallery excludes private cards from other users feed", async () => {
    const result = await gallery.listCards(reader);

    assert.ok(
        !result.cards.some(p => p.postId === galleryPostId)
    );
});

test("Gallery supports existing deletion system", async () => {
    await posts.deletePost(author, galleryPostId);

    await assert.rejects(
        gallery.getCard(author, galleryPostId),
        { code: "LIBRARY_STORY_NOT_FOUND" }
    );
});

test("Authenticated Gallery HTTP integration", async () => {
    const app = require("../server");
    const { createSession } = require("../models/sessionModel");
    const { generateToken } = require("../utils/tokenUtils");
    const { COOKIE_NAME } = require("../utils/cookieUtils");

    async function cookieFor(userId) {
        const fixture = fixtures.find(f => f.id === userId);
        assert.ok(fixture);

        const sessionId = await createSession(
            userId,
            "unused-test-password-hash",
            "Gallery API Test",
            fixture.email
        );

        return COOKIE_NAME + "=" +
            generateToken(userId, sessionId);
    }

    const authorCookie = await cookieFor(author);
    const readerCookie = await cookieFor(reader);
    const adminCookie = await cookieFor(admin);

    const server = await new Promise((resolve, reject) => {
        const instance = app.listen(0, "127.0.0.1", () => {
            resolve(instance);
        });

        instance.once("error", reject);
    });

    const base = "http://127.0.0.1:" +
        server.address().port + "/api";

    async function request(path, cookie, method = "GET", body) {
        const headers = {
            Origin: process.env.FRONTEND_URL
        };

        if (cookie) headers.Cookie = cookie;

        if (body !== undefined) {
            headers["Content-Type"] = "application/json";
        }

        const response = await fetch(base + path, {
            method,
            headers,
            body: body === undefined
                ? undefined
                : JSON.stringify(body)
        });

        return {
            status: response.status,
            body: await response.json()
        };
    }

    try {
        let r = await request("/gallery/feed");
        assert.equal(r.status, 401);

        r = await request("/gallery/templates", readerCookie);
        assert.equal(r.status, 200);
        assert.equal(r.body.length, 6);

        r = await request("/gallery/categories", readerCookie);
        assert.equal(r.status, 200);
        assert.equal(r.body.length, 4);

        r = await request(
            "/gallery/cards",
            authorCookie,
            "POST",
            {
                ...galleryInput,
                backgroundColor: "invalid"
            }
        );

        assert.equal(r.status, 400);

        r = await request(
            "/gallery/cards",
            authorCookie,
            "POST",
            galleryInput
        );

        assert.equal(r.status, 201);

        const id = r.body.postId;
        assert.ok(id);

        const cardPath = "/gallery/cards/" + id;
        const postPath = "/literary/posts/" + id;

        r = await request(cardPath, readerCookie);
        assert.equal(r.status, 404);

        r = await request(cardPath, authorCookie);
        assert.equal(r.status, 200);
        assert.equal(r.body.status, "draft");

        r = await request(
            cardPath,
            readerCookie,
            "PUT",
            galleryInput
        );

        assert.equal(r.status, 404);

        r = await request(
            cardPath,
            authorCookie,
            "PUT",
            {
                ...galleryInput,
                backgroundColor: "#123456"
            }
        );

        assert.equal(r.status, 200);

        r = await request(
            postPath + "/publish",
            authorCookie,
            "POST",
            {}
        );

        assert.equal(r.status, 200);

        r = await request(cardPath, readerCookie);
        assert.equal(r.status, 200);
        assert.equal(r.body.backgroundColor, "#123456");

        r = await request("/gallery/feed", readerCookie);
        assert.equal(r.status, 200);

        assert.ok(
            r.body.cards.some(p => p.postId === id)
        );

        r = await request(
            postPath + "/like",
            readerCookie,
            "PUT",
            {}
        );

        assert.equal(r.status, 200);

        const featuredPath = "/literary/admin/featured/" + id;

        r = await request(
            featuredPath,
            readerCookie,
            "PUT",
            { displayOrder: 0 }
        );

        assert.equal(r.status, 403);

        r = await request(
            featuredPath,
            adminCookie,
            "PUT",
            { displayOrder: 0 }
        );

        assert.equal(r.status, 200);

        r = await request("/gallery/featured", readerCookie);
        assert.equal(r.status, 200);

        assert.ok(
            r.body.some(p => p.postId === id)
        );

        r = await request(
            cardPath,
            authorCookie,
            "PUT",
            {
                ...galleryInput,
                visibility: "private"
            }
        );

        assert.equal(r.status, 200);

        r = await request(cardPath, readerCookie);
        assert.equal(r.status, 404);

        r = await request("/gallery/featured", readerCookie);
        assert.equal(r.status, 200);

        assert.ok(
            !r.body.some(p => p.postId === id)
        );

        r = await request(
            postPath,
            authorCookie,
            "DELETE"
        );

        assert.equal(r.status, 200);

        r = await request(cardPath, authorCookie);
        assert.equal(r.status, 404);

    } finally {
        await new Promise(resolve => server.close(resolve));
    }
});

test.after(async () => {
    try {
        if (!safe) return;

        const connection = await pool.getConnection();

        try {
            await connection.beginTransaction();

            for (const fixture of fixtures) {
                const [rows] = await connection.execute(`
                    SELECT id FROM users
                    WHERE id = ?
                      AND username = ?
                      AND email = ?
                    FOR UPDATE
                `, [
                    fixture.id,
                    fixture.username,
                    fixture.email
                ]);

                assert.equal(rows.length, 1);
            }

            if (fixtures.length) {
                const ids = fixtures.map(f => f.id);
                const marks = ids.map(() => "?").join(",");

                await connection.execute(`
                    DELETE FROM literary_moderation_logs
                    WHERE actor_id IN (${marks})
                `, ids);

                await connection.execute(`
                    DELETE FROM literary_reports
                    WHERE reporter_id IN (${marks})
                `, ids);

                await connection.execute(`
                    DELETE FROM writing_challenges
                    WHERE created_by IN (${marks})
                `, ids);

                await connection.execute(`
                    DELETE FROM literary_posts
                    WHERE user_id IN (${marks})
                `, ids);

                await connection.execute(`
                    DELETE FROM user_follows
                    WHERE follower_id IN (${marks})
                       OR following_id IN (${marks})
                `, [...ids, ...ids]);

                for (const fixture of fixtures) {
                    await connection.execute(`
                        DELETE FROM profiles WHERE user_id = ?
                    `, [fixture.id]);

                    await connection.execute(`
                        DELETE FROM users
                        WHERE id = ?
                          AND username = ?
                          AND email = ?
                    `, [
                        fixture.id,
                        fixture.username,
                        fixture.email
                    ]);
                }
            }

            await connection.commit();
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    } finally {
        await pool.end();
    }
});
