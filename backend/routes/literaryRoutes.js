"use strict";

const express = require("express");

const { rateLimit } = require("express-rate-limit");

const {
    authenticate
} = require("../middleware/authMiddleware");

const {
    endpoint
} = require("../controllers/storyPublicationEndpoint");

const {
    invalid
} = require("../validators/literaryPostValidator");

const model = require("../models/literaryPostModel");

const router = express.Router();

router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
});

router.use(authenticate);

const writes = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 60,
    standardHeaders: "draft-7",
    legacyHeaders: false
});

router.get("/categories", endpoint(async (req, res) => {
    res.json({
        categories: await model.listCategories()
    });
}));

router.get("/feed", endpoint(async (req, res) => {
    res.json(await model.listFeed(
        req.user.id,
        req.query
    ));
}));

router.get("/posts/mine", endpoint(async (req, res) => {
    res.json(await model.listMyPosts(
        req.user.id,
        req.query
    ));
}));

router.get("/posts/:postId", endpoint(async (req, res) => {
    res.json(await model.getPost(
        req.user.id,
        req.params.postId
    ));
}));

router.post("/posts", writes, endpoint(async (req, res) => {
    res.status(201).json(await model.createPost(
        req.user.id,
        req.body
    ));
}));

router.put("/posts/:postId", writes, endpoint(async (req, res) => {
    res.json(await model.updatePost(
        req.user.id,
        req.params.postId,
        req.body
    ));
}));

router.post("/posts/:postId/publish", writes, endpoint(async (req, res) => {
    if (req.body && Object.keys(req.body).length) {
        invalid();
    }

    res.json(await model.publishPost(
        req.user.id,
        req.params.postId
    ));
}));

router.delete("/posts/:postId", writes, endpoint(async (req, res) => {
    res.json(await model.deletePost(
        req.user.id,
        req.params.postId
    ));
}));

const engagement = require("../models/literaryEngagementModel");

router.put("/posts/:postId/like", writes, endpoint(async (req, res) => {
    res.json(await engagement.setLike(
        req.user.id, req.params.postId, true
    ));
}));

router.delete("/posts/:postId/like", writes, endpoint(async (req, res) => {
    res.json(await engagement.setLike(
        req.user.id, req.params.postId, false
    ));
}));

router.put("/posts/:postId/bookmark", writes, endpoint(async (req, res) => {
    res.json(await engagement.setBookmark(
        req.user.id, req.params.postId, true
    ));
}));

router.delete("/posts/:postId/bookmark", writes, endpoint(async (req, res) => {
    res.json(await engagement.setBookmark(
        req.user.id, req.params.postId, false
    ));
}));

router.get("/bookmarks", endpoint(async (req, res) => {
    if (Object.keys(req.query).some(key => key !== "page")) {
        invalid();
    }

    res.json(await engagement.listBookmarks(
        req.user.id, req.query.page
    ));
}));

router.get("/posts/:postId/engagement", endpoint(async (req, res) => {
    res.json(await engagement.getEngagement(
        req.user.id, req.params.postId
    ));
}));

router.put("/posts/:postId/tags", writes, endpoint(async (req, res) => {
    if (
        !req.body ||
        Object.keys(req.body).length !== 1 ||
        !Object.hasOwn(req.body, "tags")
    ) {
        invalid();
    }

    res.json(await engagement.setTags(
        req.user.id, req.params.postId, req.body.tags
    ));
}));

router.get("/posts/:postId/tags", endpoint(async (req, res) => {
    res.json(await engagement.getTags(
        req.user.id, req.params.postId
    ));
}));

const comments = require("../models/literaryCommentModel");
const follows = require("../models/userFollowModel");

router.get("/posts/:postId/comments", endpoint(async (req, res) => {
    if (Object.keys(req.query).some(key => key !== "page")) {
        invalid();
    }

    res.json(await comments.listComments(
        req.user.id,
        req.params.postId,
        req.query.page
    ));
}));

router.post("/posts/:postId/comments", writes, endpoint(async (req, res) => {
    res.status(201).json(await comments.createComment(
        req.user.id,
        req.params.postId,
        req.body
    ));
}));

router.put("/posts/:postId/comments/:commentId", writes, endpoint(async (req, res) => {
    res.json(await comments.updateComment(
        req.user.id,
        req.params.postId,
        req.params.commentId,
        req.body
    ));
}));

router.delete("/posts/:postId/comments/:commentId", writes, endpoint(async (req, res) => {
    res.json(await comments.deleteComment(
        req.user.id,
        req.params.postId,
        req.params.commentId
    ));
}));

router.put("/users/:userId/follow", writes, endpoint(async (req, res) => {
    res.json(await follows.setFollow(
        req.user.id,
        req.params.userId,
        true
    ));
}));

router.delete("/users/:userId/follow", writes, endpoint(async (req, res) => {
    res.json(await follows.setFollow(
        req.user.id,
        req.params.userId,
        false
    ));
}));

router.get("/followers", endpoint(async (req, res) => {
    if (Object.keys(req.query).some(key => key !== "page")) {
        invalid();
    }

    res.json(await follows.listConnections(
        req.user.id,
        "followers",
        req.query.page
    ));
}));

router.get("/following", endpoint(async (req, res) => {
    if (Object.keys(req.query).some(key => key !== "page")) {
        invalid();
    }

    res.json(await follows.listConnections(
        req.user.id,
        "following",
        req.query.page
    ));
}));

router.get("/tags/:tag/posts", endpoint(async (req, res) => {
    if (Object.keys(req.query).some(key => key !== "page")) {
        invalid();
    }

    const pool = require("../config/db");

    const { validatePage } =
        require("../validators/storyReadingValidator");

    const [tag] = engagement.validateTags([req.params.tag]);

    const page = validatePage(req.query.page);

    if (!page) invalid();

    const [rows] = await pool.execute(`
        SELECT
            CAST(p.id AS CHAR) AS postId,
            CAST(p.user_id AS CHAR) AS userId,
            p.section,
            p.title,
            p.content,
            p.visibility,
            u.username AS authorUsername,
            p.published_at AS publishedAt
        FROM literary_post_tags pt
        JOIN literary_tags t ON t.id = pt.tag_id
        JOIN literary_posts p ON p.id = pt.post_id
        JOIN users u ON u.id = p.user_id
        WHERE t.name = ?
          AND p.status = 'published'
          AND u.status = 'active'
          AND u.email_verified_at IS NOT NULL
          AND (
              p.visibility = 'public'
              OR p.user_id = ?
              OR (
                  p.visibility = 'followers'
                  AND EXISTS (
                      SELECT 1 FROM user_follows f
                      WHERE f.follower_id = ?
                        AND f.following_id = p.user_id
                  )
              )
          )
        ORDER BY p.published_at DESC, p.id DESC
        LIMIT 21 OFFSET ?
    `, [
        tag,
        req.user.id,
        req.user.id,
        (page - 1) * 20
    ]);

    res.json({
        tag,
        page,
        pageSize: 20,
        hasMore: rows.length > 20,
        posts: rows.slice(0, 20)
    });
}));

const challenges = require("../models/literaryChallengeModel");

function challengePage(req) {
    if (Object.keys(req.query).some(key => key !== "page")) {
        invalid();
    }

    return req.query.page;
}

router.get("/featured", endpoint(async (req, res) => {
    res.json({
        posts: await challenges.listFeatured()
    });
}));

router.get("/challenges", endpoint(async (req, res) => {
    res.json(await challenges.listChallenges(
        challengePage(req)
    ));
}));

router.get("/challenges/:challengeId/entries", endpoint(async (req, res) => {
    res.json(await challenges.listEntries(
        req.params.challengeId,
        challengePage(req)
    ));
}));

router.post("/challenges/:challengeId/entries", writes, endpoint(async (req, res) => {
    res.status(201).json(await challenges.submitEntry(
        req.user.id,
        req.params.challengeId,
        req.body
    ));
}));

router.put("/admin/featured/:postId", writes, endpoint(async (req, res) => {
    res.json(await challenges.setFeatured(
        req.user.id,
        req.params.postId,
        req.body
    ));
}));

router.delete("/admin/featured/:postId", writes, endpoint(async (req, res) => {
    res.json(await challenges.removeFeatured(
        req.user.id,
        req.params.postId
    ));
}));

router.get("/admin/challenges", endpoint(async (req, res) => {
    res.json(await challenges.listAdminChallenges(
        req.user.id,
        challengePage(req)
    ));
}));

router.post("/admin/challenges", writes, endpoint(async (req, res) => {
    res.status(201).json(await challenges.createChallenge(
        req.user.id,
        req.body
    ));
}));

router.put("/admin/challenges/:challengeId", writes, endpoint(async (req, res) => {
    res.json(await challenges.updateChallenge(
        req.user.id,
        req.params.challengeId,
        req.body
    ));
}));

router.put("/admin/challenges/:challengeId/status", writes, endpoint(async (req, res) => {
    res.json(await challenges.setChallengeStatus(
        req.user.id,
        req.params.challengeId,
        req.body
    ));
}));

const moderation = require("../models/literaryModerationModel");

router.post("/posts/:postId/reports", writes, endpoint(async (req, res) => {
    const result = await moderation.submitReport(
        req.user.id,
        req.params.postId,
        req.body
    );

    res.status(result.alreadyReported ? 200 : 201).json(result);
}));

router.get("/moderation/reports", endpoint(async (req, res) => {
    res.json(await moderation.listReports(
        req.user.id,
        req.query
    ));
}));

router.post("/moderation/reports/:reportId/action", writes, endpoint(async (req, res) => {
    res.json(await moderation.reviewReport(
        req.user.id,
        req.params.reportId,
        req.body
    ));
}));

router.post("/moderation/posts/:postId/action", writes, endpoint(async (req, res) => {
    res.json(await moderation.moderateContent(
        req.user.id,
        req.params.postId,
        "post",
        req.body
    ));
}));

router.post("/moderation/comments/:commentId/action", writes, endpoint(async (req, res) => {
    res.json(await moderation.moderateContent(
        req.user.id,
        req.params.commentId,
        "comment",
        req.body
    ));
}));

router.get("/moderation/history", endpoint(async (req, res) => {
    if (Object.keys(req.query).some(key => key !== "page")) {
        invalid();
    }

    res.json(await moderation.listModerationHistory(
        req.user.id,
        req.query.page
    ));
}));

router.get("/users/:userId/writings", endpoint(async (req, res) => {
    res.json(await model.listProfileWritings(
        req.user.id,
        req.params.userId,
        req.query
    ));
}));

module.exports = router;
