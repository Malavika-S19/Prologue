"use strict";

const {
    validateId,
    validatePage,
    validBody
} = require("./storyReadingValidator");

function validateRating(value) {
    return (
        Number.isInteger(value) &&
        value >= 1 &&
        value <= 5
    );
}

function validateReview(body) {
    if (!validBody(body, [
        "rating",
        "reviewText",
        "containsSpoilers"
    ])) {
        return null;
    }

    if (!validateRating(body.rating)) {
        return null;
    }

    let reviewText = null;

    if (
        body.reviewText !== undefined &&
        body.reviewText !== null
    ) {
        if (typeof body.reviewText !== "string") {
            return null;
        }

        reviewText = body.reviewText
            .normalize("NFC")
            .trim();

        if (
            Array.from(reviewText).length > 3000 ||
            /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(reviewText)
        ) {
            return null;
        }

        reviewText = reviewText || null;
    }

    const containsSpoilers =
        body.containsSpoilers === undefined
            ? false
            : body.containsSpoilers;

    if (typeof containsSpoilers !== "boolean") {
        return null;
    }

    if (containsSpoilers && !reviewText) {
        return null;
    }

    return {
        rating: body.rating,
        reviewText,
        containsSpoilers
    };
}

function validateReviewFilters(query) {
    if (!validBody(query, [
        "page",
        "sort",
        "rating",
        "spoilers"
    ])) {
        return null;
    }

    const page = validatePage(query.page);

    if (page === null) {
        return null;
    }

    const sort = query.sort === undefined
        ? "newest"
        : query.sort;

    if (![
        "newest",
        "oldest",
        "highest",
        "lowest"
    ].includes(sort)) {
        return null;
    }

    let rating = null;

    if (query.rating !== undefined) {
        if (
            typeof query.rating !== "string" ||
            !/^[1-5]$/.test(query.rating)
        ) {
            return null;
        }

        rating = Number(query.rating);
    }

    const spoilers = query.spoilers === undefined
        ? "hide"
        : query.spoilers;

    if (!["hide", "include"].includes(spoilers)) {
        return null;
    }

    return {
        page,
        sort,
        rating,
        spoilers
    };
}

module.exports = {
    validateId,
    validatePage,
    validateRating,
    validateReview,
    validateReviewFilters
};
