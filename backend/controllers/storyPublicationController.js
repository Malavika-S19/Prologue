"use strict";

const publications = require(
    "../models/storyPublicationModel"
);

const queries = require(
    "../models/storyPublicationQueryModel"
);

const {
    endpoint
} = require("./storyPublicationEndpoint");

const submit = endpoint(async (req, res) => {
    const result = await publications.submitPublication(
        req.user.id,
        req.params.storyId,
        req.body
    );

    res.status(201).json(result);
});

const withdraw = endpoint(async (req, res) => {
    res.json(await publications.withdrawPublication(
        req.user.id,
        req.params.storyId,
        req.params.publicationId
    ));
});

const unpublish = endpoint(async (req, res) => {
    res.json(await publications.unpublishStory(
        req.user.id,
        req.params.storyId
    ));
});

const mine = endpoint(async (req, res) => {
    res.json(await queries.listMyPublications(
        req.user.id,
        req.query
    ));
});

module.exports = {
    submit,
    withdraw,
    unpublish,
    mine
};
