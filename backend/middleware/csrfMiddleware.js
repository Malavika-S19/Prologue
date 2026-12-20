const csrfProtection = (req, res, next) => {
    const safeMethods = ["GET", "HEAD", "OPTIONS"];

    if (safeMethods.includes(req.method)) {
        return next();
    }

    const origin = req.get("Origin");
    const allowedOrigin = process.env.FRONTEND_URL;

    if (!origin || origin !== allowedOrigin) {
        return res.status(403).json({
            message: "Request origin is not allowed."
        });
    }

    next();
};

module.exports = { csrfProtection };
