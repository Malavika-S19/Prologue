"use strict";

const express = require("express");

const {
    endpoint
} = require("../controllers/storyPublicationEndpoint");

const {
    getStoryOfTheDay,
    getDiscoveryHome,
    getStoryDashboard
} = require("../models/storyDiscoveryModel");

const router = express.Router();

router.get("/daily", endpoint(async (req, res) => {
    res.json({
        story: await getStoryOfTheDay()
    });
}));

router.get("/home", endpoint(async (req, res) => {
    res.json(await getDiscoveryHome());
}));

router.get("/dashboard", endpoint(async (req, res) => {
    res.json(await getStoryDashboard(req.user.id));
}));

module.exports = router;
