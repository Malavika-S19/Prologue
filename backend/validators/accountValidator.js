function validBody(body, allowedFields) {

    return Boolean(
        body &&
        typeof body === "object" &&
        !Array.isArray(body) &&
        Object.keys(body).every(
            key => allowedFields.includes(key)
        )
    );
}

function validCurrentPassword(password) {

    return (
        typeof password === "string" &&
        password.length > 0 &&
        Buffer.byteLength(password, "utf8") <= 72
    );
}

function validNewPassword(password) {

    return (
        typeof password === "string" &&
        password.length >= 8 &&
        Buffer.byteLength(password, "utf8") <= 72 &&
        /[A-Z]/.test(password) &&
        /[a-z]/.test(password) &&
        /[0-9]/.test(password) &&
        /[^A-Za-z0-9\s]/.test(password)
    );
}

function validateUsernameChange(req, res, next) {

    if (!validBody(req.body, ["username"])) {
        return res.status(400).json({
            message: "Invalid username change request"
        });
    }

    if (typeof req.body.username !== "string") {
        return res.status(400).json({
            message: "Username is required"
        });
    }

    const username = req.body.username
        .trim()
        .toLowerCase();

    if (!/^[a-z0-9_]{3,30}$/.test(username)) {
        return res.status(400).json({
            message: "Username must contain 3 to 30 letters, numbers or underscores"
        });
    }

    req.body = { username };

    next();
}

function validatePasswordChange(req, res, next) {

    const fields = [
        "current_password",
        "new_password",
        "confirm_password"
    ];

    if (!validBody(req.body, fields)) {
        return res.status(400).json({
            message: "Invalid password change request"
        });
    }

    const {
        current_password,
        new_password,
        confirm_password
    } = req.body;

    if (!validCurrentPassword(current_password)) {
        return res.status(400).json({
            message: "Valid current password is required"
        });
    }

    if (!validNewPassword(new_password)) {
        return res.status(400).json({
            message: "New password must contain at least 8 characters, uppercase, lowercase, number and special character, and must not exceed 72 bytes"
        });
    }

    if (new_password !== confirm_password) {
        return res.status(400).json({
            message: "Passwords do not match"
        });
    }

    if (current_password === new_password) {
        return res.status(400).json({
            message: "New password must differ from current password"
        });
    }

    req.body = {
        current_password,
        new_password
    };

    next();
}

function validateDeactivation(req, res, next) {

    if (!validBody(req.body, ["password"])) {
        return res.status(400).json({
            message: "Invalid deactivation request"
        });
    }

    if (!validCurrentPassword(req.body.password)) {
        return res.status(400).json({
            message: "Password confirmation is required"
        });
    }

    req.body = {
        password: req.body.password
    };

    next();
}

function validateSessionId(req, res, next) {

    if (
        typeof req.params.sessionId !== "string" ||
        !/^[a-f0-9]{64}$/.test(req.params.sessionId)
    ) {
        return res.status(400).json({
            message: "Invalid session identifier"
        });
    }

    next();
}

module.exports = {
    validateUsernameChange,
    validatePasswordChange,
    validateDeactivation,
    validateSessionId
};
