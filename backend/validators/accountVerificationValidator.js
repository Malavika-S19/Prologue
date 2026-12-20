function validBody(body, allowedFields) {
    return body &&
        typeof body === "object" &&
        !Array.isArray(body) &&
        Object.keys(body).every(
            key => allowedFields.includes(key)
        );
}

function validPassword(password) {
    return typeof password === "string" &&
        password.length > 0 &&
        Buffer.byteLength(password, "utf8") <= 72;
}

function normalizeEmail(email) {
    if (typeof email !== "string") {
        return null;
    }

    const normalized = email.trim().toLowerCase();

    if (
        normalized.length > 254 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)
    ) {
        return null;
    }

    return normalized;
}

function validOTP(otp) {
    return typeof otp === "string" &&
        /^\d{6}$/.test(otp);
}

function validateEmailChangeRequest(req, res, next) {
    const body = req.body;

    if (!validBody(body, [
        "current_password",
        "new_email"
    ])) {
        return res.status(400).json({
            message: "Invalid request fields."
        });
    }

    const email = normalizeEmail(body.new_email);

    if (!email || !validPassword(body.current_password)) {
        return res.status(400).json({
            message: "Valid new email and current password are required."
        });
    }

    req.body = {
        current_password: body.current_password,
        new_email: email
    };

    next();
}

function validateEmailChangeVerification(req, res, next) {
    const body = req.body;

    if (
        !validBody(body, ["current_password", "otp"]) ||
        !validPassword(body.current_password) ||
        !validOTP(body.otp)
    ) {
        return res.status(400).json({
            message: "Current password and six-digit OTP are required."
        });
    }

    next();
}

function validateReactivationRequest(req, res, next) {
    const body = req.body;

    if (!validBody(body, ["email", "password"])) {
        return res.status(400).json({
            message: "Invalid request fields."
        });
    }

    const email = normalizeEmail(body.email);

    if (!email || !validPassword(body.password)) {
        return res.status(400).json({
            message: "Valid email and password are required."
        });
    }

    req.body = {
        email,
        password: body.password
    };

    next();
}

function validateReactivationVerification(req, res, next) {
    const body = req.body;

    if (!validBody(body, ["email", "password", "otp"])) {
        return res.status(400).json({
            message: "Invalid request fields."
        });
    }

    const email = normalizeEmail(body.email);

    if (
        !email ||
        !validPassword(body.password) ||
        !validOTP(body.otp)
    ) {
        return res.status(400).json({
            message: "Email, password and six-digit OTP are required."
        });
    }

    req.body = {
        email,
        password: body.password,
        otp: body.otp
    };

    next();
}

module.exports = {
    validateEmailChangeRequest,
    validateEmailChangeVerification,
    validateReactivationRequest,
    validateReactivationVerification
};
