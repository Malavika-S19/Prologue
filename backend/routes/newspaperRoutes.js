"use strict";

const express = require("express");
const { rateLimit } = require("express-rate-limit");

const {
    authenticate
} = require("../middleware/authMiddleware");

const {
    allowRoles
} = require("../middleware/roleMiddleware");

const controller = require("../controllers/newspaperController");

const router = express.Router();

router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
});

const admin = express.Router();

admin.use(authenticate);
admin.use(allowRoles("admin"));

const writes = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 60,
    standardHeaders: true,
    legacyHeaders: false
});

admin.get("/issues", controller.listIssues);

admin.get("/issues/:id", controller.getIssue);

admin.post(
    "/issues",
    writes,
    controller.createIssue
);

admin.put(
    "/issues/:id",
    writes,
    controller.updateIssue
);

admin.post(
    "/issues/:id/articles",
    writes,
    controller.createArticle
);

admin.put(
    "/articles/:id",
    writes,
    controller.updateArticle
);

admin.delete(
    "/articles/:id",
    writes,
    controller.deleteArticle
);

const submissions = require("../controllers/newspaperSubmissionController");

const submissionWrites = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: true,
    legacyHeaders: false
});

router.post(
    "/submissions",
    authenticate,
    submissionWrites,
    submissions.createSubmission
);

router.get(
    "/submissions/mine",
    authenticate,
    submissions.listMine
);

router.get(
    "/submissions/mine/:id",
    authenticate,
    submissions.getMine
);

admin.get(
    "/submissions",
    submissions.listAll
);

admin.get(
    "/submissions/:id",
    submissions.getSubmission
);

admin.patch(
    "/submissions/:id/review",
    writes,
    submissions.reviewSubmission
);

admin.post(
    "/issues/:id/submissions/:submissionId",
    writes,
    submissions.includeSubmission
);

const publication = require("../controllers/newspaperPublicationController");

admin.patch(
    "/issues/:id/schedule",
    writes,
    publication.schedule
);

admin.patch(
    "/issues/:id/cancel-schedule",
    writes,
    publication.cancelSchedule
);

admin.patch(
    "/issues/:id/publish",
    writes,
    publication.publish
);

admin.patch(
    "/issues/:id/archive",
    writes,
    publication.archive
);

router.get(
    "/issues",
    publication.listPublicIssues
);

router.get(
    "/issues/latest",
    publication.latestIssue
);

router.get(
    "/issues/:id",
    publication.publicIssue
);

router.get(
    "/articles/:id",
    publication.publicArticle
);

const media = require("../controllers/newspaperMediaController");

const {
    uploadCover,
    uploadPdf
} = require("../middleware/newspaperUploadMiddleware");

const mediaWrites = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false
});

admin.post(
    "/issues/:id/media/cover",
    mediaWrites,
    uploadCover,
    media.uploadCover
);

admin.post(
    "/issues/:id/media/pdf",
    mediaWrites,
    uploadPdf,
    media.uploadPdf
);

admin.delete(
    "/issues/:id/media/:kind",
    mediaWrites,
    media.remove
);

admin.get(
    "/issues/:id/media/:kind",
    media.adminAccess
);

router.get(
    "/issues/:id/media/:kind",
    publicationMediaAccess
);

function publicationMediaAccess(req, res, next) {
    return media.publicAccess(req, res, next);
}

router.use("/admin", admin);

module.exports = router;
