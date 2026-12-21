"use strict";

const express = require("express");
const { rateLimit } = require("express-rate-limit");

const controller = require(
    "../controllers/storyLibraryController"
);

const router = express.Router();

const writeLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 150,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: {
        message: "Too many library requests."
    }
});

router.get(
    "/bookmarks",
    controller.listBookmarks
);

router.post(
    "/bookmarks",
    writeLimiter,
    controller.addBookmark
);

router.delete(
    "/bookmarks/:storyId",
    writeLimiter,
    controller.removeBookmark
);

router.get(
    "/collections",
    controller.listCollections
);

router.post(
    "/collections",
    writeLimiter,
    controller.createCollection
);

router.get(
    "/collections/:collectionId",
    controller.getCollection
);

router.put(
    "/collections/:collectionId",
    writeLimiter,
    controller.updateCollection
);

router.delete(
    "/collections/:collectionId",
    writeLimiter,
    controller.deleteCollection
);

router.post(
    "/collections/:collectionId/stories",
    writeLimiter,
    controller.addStory
);

router.delete(
    "/collections/:collectionId/stories/:storyId",
    writeLimiter,
    controller.removeStory
);

module.exports = router;
