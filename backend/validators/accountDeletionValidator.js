function validateBody(req, res, next, verify) {
    const body = req.body;

    const allowed = verify
        ? ["current_password", "otp"]
        : ["current_password"];

    if (!body ||
        typeof body !== "object" ||
        Array.isArray(body) ||
        !Object.keys(body).every(key => allowed.includes(key)) ||
        typeof body.current_password !== "string" ||
        !body.current_password.length ||
        Buffer.byteLength(body.current_password, "utf8") > 72 ||
        (verify && (
            typeof body.otp !== "string" ||
            !/^\d{6}$/.test(body.otp)
        ))) {
        return res.status(400).json({
            message: verify
                ? "Current password and six-digit OTP are required."
                : "Current password is required."
        });
    }

    next();
}

module.exports = {
    validateDeletionRequest: (req, res, next) =>
        validateBody(req, res, next, false),

    validateDeletionVerification: (req, res, next) =>
        validateBody(req, res, next, true)
};

function validateCancellationBody(req, res, next, verify) {
    const body = req.body;

    const allowed = verify
        ? ["email", "password", "otp"]
        : ["email", "password"];

    if (!body ||
        typeof body !== "object" ||
        Array.isArray(body) ||
        !Object.keys(body).every(key => allowed.includes(key)) ||
        typeof body.email !== "string" ||
        typeof body.password !== "string" ||
        !body.password.length ||
        Buffer.byteLength(body.password, "utf8") > 72 ||
        (verify && (
            typeof body.otp !== "string" ||
            !/^\d{6}$/.test(body.otp)
        ))) {
        return res.status(400).json({
            message: "Invalid cancellation request."
        });
    }

    const email = body.email.trim().toLowerCase();

    if (email.length > 254 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({
            message: "Invalid email address."
        });
    }

    req.body.email = email;
    next();
}

module.exports.validateCancellationRequest =
    (req, res, next) =>
        validateCancellationBody(req, res, next, false);

module.exports.validateCancellationVerification =
    (req, res, next) =>
        validateCancellationBody(req, res, next, true);
