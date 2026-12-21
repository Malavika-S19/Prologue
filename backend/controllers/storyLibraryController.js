"use strict";

const bookmarks = require(
    "../models/storyBookmarkModel"
);

const collections = require(
    "../models/storyCollectionModel"
);

const queries = require(
    "../models/storyCollectionQueryModel"
);

const {
    validateId,
    validatePage,
    validBody
} = require("../validators/storyLibraryValidator");

const errors = {
    INVALID_LIBRARY_INPUT: [
        400, "Invalid library input."
    ],
    LIBRARY_USER_INELIGIBLE: [
        403, "Account is not eligible."
    ],
    LIBRARY_STORY_NOT_FOUND: [
        404, "Story not found."
    ],
    COLLECTION_NOT_FOUND: [
        404, "Collection not found."
    ],
    COLLECTION_NAME_EXISTS: [
        409, "Collection name already exists."
    ]
};

function endpoint(handler) {
    return async (req, res, next) => {
        try {
            await handler(req, res);
        } catch (error) {
            const known = errors[error.code];

            if (known) {
                return res.status(known[0]).json({
                    message: known[1]
                });
            }

            if (error.code === "ER_DUP_ENTRY") {
                return res.status(409).json({
                    message: "Library entry already exists."
                });
            }

            next(error);
        }
    };
}

function invalid() {
    throw Object.assign(
        new Error("Invalid library input."),
        { code: "INVALID_LIBRARY_INPUT" }
    );
}

function pageNumber(req) {
    const page = validatePage(req.query.page);

    if (page === null) {
        invalid();
    }

    return page;
}

function storyBody(req) {
    if (
        !validBody(req.body, ["storyId"]) ||
        !validateId(req.body.storyId)
    ) {
        invalid();
    }

    return req.body.storyId;
}

const addBookmark = endpoint(async (req, res) => {
    const result = await bookmarks.addBookmark(
        req.user.id,
        storyBody(req)
    );

    res.status(result.created ? 201 : 200)
        .json(result);
});

const removeBookmark = endpoint(async (req, res) => {
    const result = await bookmarks.removeBookmark(
        req.user.id,
        req.params.storyId
    );

    res.json(result);
});

const listBookmarks = endpoint(async (req, res) => {
    res.json(await bookmarks.listBookmarks(
        req.user.id,
        pageNumber(req)
    ));
});

const createCollection = endpoint(async (req, res) => {
    const result = await collections.createCollection(
        req.user.id,
        req.body
    );

    res.status(201).json(result);
});

const updateCollection = endpoint(async (req, res) => {
    res.json(await collections.updateCollection(
        req.user.id,
        req.params.collectionId,
        req.body
    ));
});

const deleteCollection = endpoint(async (req, res) => {
    res.json(await collections.deleteCollection(
        req.user.id,
        req.params.collectionId
    ));
});

const listCollections = endpoint(async (req, res) => {
    res.json(await queries.listCollections(
        req.user.id,
        pageNumber(req)
    ));
});

const getCollection = endpoint(async (req, res) => {
    res.json(await queries.getCollection(
        req.user.id,
        req.params.collectionId,
        pageNumber(req)
    ));
});

const addStory = endpoint(async (req, res) => {
    const result = await collections.addStory(
        req.user.id,
        req.params.collectionId,
        storyBody(req)
    );

    res.status(result.created ? 201 : 200)
        .json(result);
});

const removeStory = endpoint(async (req, res) => {
    res.json(await collections.removeStory(
        req.user.id,
        req.params.collectionId,
        req.params.storyId
    ));
});

module.exports = {
    addBookmark,
    removeBookmark,
    listBookmarks,
    createCollection,
    updateCollection,
    deleteCollection,
    listCollections,
    getCollection,
    addStory,
    removeStory
};
