const INTERESTS = Object.freeze([
    "reading",
    "creative_writing",
    "ai_stories",
    "poetry",
    "literary_competitions",
    "book_discussions",
    "literary_events"
]);

function validateInterests(req, res, next) {
    const body = req.body;

    if (
        !body ||
        typeof body !== "object" ||
        Array.isArray(body) ||
        Object.keys(body).some(key => key !== "interests") ||
        !Array.isArray(body.interests)
    ) {
        return res.status(400).json({
            message: "Provide a valid interests array"
        });
    }

    if (body.interests.length > INTERESTS.length) {
        return res.status(400).json({
            message: "Too many interests selected"
        });
    }

    if (
        body.interests.some(
            interest =>
                typeof interest !== "string" ||
                !INTERESTS.includes(interest)
        )
    ) {
        return res.status(400).json({
            message: "Invalid interest selected"
        });
    }

    req.body = {
        interests: [...new Set(body.interests)]
    };

    next();
}

module.exports = {
    INTERESTS,
    validateInterests
};
