"use strict";

const express = require("express");
const { rateLimit } = require("express-rate-limit");

const {
    authenticate
} = require("../middleware/authMiddleware");

const {
    endpoint
} = require("../controllers/storyPublicationEndpoint");

const gallery = require("../models/galleryModel");

const router = express.Router();

router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
});

router.use(authenticate);

const writes = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 60,
    standardHeaders: true,
    legacyHeaders: false
});

router.get("/templates", endpoint(async (req, res) => {
    res.json(await gallery.listTemplates());
}));

router.get("/categories", endpoint(async (req, res) => {
    res.json(await gallery.listCategories());
}));

router.get("/feed", endpoint(async (req, res) => {
    res.json(await gallery.listCards(
        req.user.id,
        req.query
    ));
}));

router.get("/cards/mine", endpoint(async (req, res) => {
    res.json(await gallery.listCards(
        req.user.id,
        req.query,
        true
    ));
}));

router.get("/featured", endpoint(async (req, res) => {
    res.json(await gallery.listFeatured());
}));

router.get("/cards/:postId", endpoint(async (req, res) => {
    res.json(await gallery.getCard(
        req.user.id,
        req.params.postId
    ));
}));

router.post("/cards", writes, endpoint(async (req, res) => {
    res.status(201).json(await gallery.createCard(
        req.user.id,
        req.body
    ));
}));

router.put("/cards/:postId", writes, endpoint(async (req, res) => {
    res.json(await gallery.updateCard(
        req.user.id,
        req.params.postId,
        req.body
    ));
}));

module.exports = router;
