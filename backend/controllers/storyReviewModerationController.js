"use strict";

const model = require(
    "../models/storyReviewModerationModel"
);

const {
    endpoint
} = require("./storyPublicationEndpoint");

const list = endpoint(async (req, res) => {
    res.json(await model.listReviews(
        req.user.id,
        req.query
    ));
});

const moderate = endpoint(async (req, res) => {
    res.json(await model.moderateReview(
        req.user.id,
        req.params.reviewId,
        req.body
    ));
});

module.exports = {
    list,
    moderate
};
