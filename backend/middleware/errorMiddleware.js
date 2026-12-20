const notFound = (req, res) => {
    res.status(404).json({
        message: "Requested endpoint not found."
    });
};

const errorHandler = (error, req, res, next) => {
    if (res.headersSent) {
        return next(error);
    }

    if (error.code === "ER_DUP_ENTRY") {
        return res.status(409).json({
            message: "Email or username already exists."
        });
    }

    if (error.type === "entity.parse.failed") {
        return res.status(400).json({
            message: "Invalid JSON request."
        });
    }

    if (error.type === "entity.too.large") {
        return res.status(413).json({
            message: "Request body is too large."
        });
    }

    console.error(
        "Backend error:",
        error.code || error.name || "UnknownError"
    );

    return res.status(500).json({
        message: "An unexpected server error occurred."
    });
};

module.exports = {
    notFound,
    errorHandler
};
