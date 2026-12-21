"use strict";

const express = require("express");
const { rateLimit } = require("express-rate-limit");

const {
    endpoint
} = require("../controllers/storyPublicationEndpoint");

const {
    allowRoles
} = require("../middleware/roleMiddleware");

const model = require("../models/storyCurationModel");

const router = express.Router();

const writes = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 60,
    standardHeaders: "draft-7",
    legacyHeaders: false
});

router.get("/featured", endpoint(async (req, res) => {
    res.json({ stories: await model.listFeatured() });
}));

router.get("/collections", endpoint(async (req, res) => {
    res.json({ collections: await model.listCollections() });
}));

router.get("/collections/:collectionId", endpoint(async (req, res) => {
    res.json(await model.getCollection(req.params.collectionId));
}));

router.use("/admin", allowRoles("admin"));

router.get("/admin/featured", endpoint(async (req, res) => {
    res.json({
        stories: await model.listAdminFeatured(req.user.id)
    });
}));

router.get("/admin/collections/:collectionId", endpoint(async (req, res) => {
    res.json(await model.getAdminCollection(
        req.user.id,
        req.params.collectionId
    ));
}));


router.get("/admin/collections", endpoint(async (req, res) => {
    res.json({
        collections: await model.listAdminCollections(req.user.id)
    });
}));

router.put("/admin/featured/:publicationId", writes, endpoint(async (req, res) => {
    res.json(await model.setFeatured(
        req.user.id, req.params.publicationId, req.body
    ));
}));

router.delete("/admin/featured/:publicationId", writes, endpoint(async (req, res) => {
    res.json(await model.removeFeatured(
        req.user.id, req.params.publicationId
    ));
}));

router.post("/admin/collections", writes, endpoint(async (req, res) => {
    res.status(201).json(await model.createCollection(
        req.user.id, req.body
    ));
}));

router.put("/admin/collections/:collectionId", writes, endpoint(async (req, res) => {
    res.json(await model.updateCollection(
        req.user.id, req.params.collectionId, req.body
    ));
}));

router.delete("/admin/collections/:collectionId", writes, endpoint(async (req, res) => {
    res.json(await model.deleteCollection(
        req.user.id, req.params.collectionId
    ));
}));

router.put("/admin/collections/:collectionId/stories/:publicationId", writes, endpoint(async (req, res) => {
    res.json(await model.addItem(
        req.user.id,
        req.params.collectionId,
        req.params.publicationId,
        req.body
    ));
}));

router.delete("/admin/collections/:collectionId/stories/:publicationId", writes, endpoint(async (req, res) => {
    res.json(await model.removeItem(
        req.user.id,
        req.params.collectionId,
        req.params.publicationId
    ));
}));

module.exports = router;
