const validEmail = (email) => {
    return typeof email === "string" &&
        email.length <= 254 &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
};

const validPassword = (password) => {
    return typeof password === "string" &&
        password.length >= 8 &&
        Buffer.byteLength(password, "utf8") <= 72 &&
        /[A-Z]/.test(password) &&
        /[a-z]/.test(password) &&
        /[0-9]/.test(password) &&
        /[^a-zA-Z0-9\s]/.test(password);
};

const validateEmail = (req, res, next) => {
    const email = typeof req.body?.email === "string"
        ? req.body.email.trim().toLowerCase()
        : "";

    if (!validEmail(email)) {
        return res.status(400).json({
            message: "Please enter a valid email address."
        });
    }

    req.body = { email };
    next();
};

const validateEmailOTP = (req, res, next) => {
    const email = typeof req.body?.email === "string"
        ? req.body.email.trim().toLowerCase()
        : "";

    const otp = req.body?.otp;

    if (!validEmail(email)) {
        return res.status(400).json({
            message: "Please enter a valid email address."
        });
    }

    if (
        typeof otp !== "string" ||
        !/^\d{6}$/.test(otp)
    ) {
        return res.status(400).json({
            message: "OTP must contain exactly six digits."
        });
    }

    req.body = { email, otp };
    next();
};

const validateLogin = (req, res, next) => {
    const identifier =
        typeof req.body?.identifier === "string"
            ? req.body.identifier.trim().toLowerCase()
            : "";

    const password = req.body?.password;

    const validIdentifier = identifier.includes("@")
        ? validEmail(identifier)
        : /^[a-z0-9_]{3,30}$/.test(identifier);

    if (
        !validIdentifier ||
        typeof password !== "string" ||
        password.length === 0 ||
        Buffer.byteLength(password, "utf8") > 72
    ) {
        return res.status(400).json({
            message: "Enter a valid email or username and password."
        });
    }

    req.body = { identifier, password };
    next();
};

const validatePasswordReset = (req, res, next) => {
    const {
        reset_token,
        password,
        confirm_password
    } = req.body || {};

    if (
        typeof reset_token !== "string" ||
        !/^[a-f0-9]{64}$/.test(reset_token)
    ) {
        return res.status(400).json({
            message: "Invalid password reset token."
        });
    }

    if (!validPassword(password)) {
        return res.status(400).json({
            message:
                "Password must contain at least 8 characters, " +
                "uppercase, lowercase, number and special character, " +
                "and must not exceed 72 bytes."
        });
    }

    if (password !== confirm_password) {
        return res.status(400).json({
            message: "Passwords do not match."
        });
    }

    req.body = { reset_token, password };
    next();
};

module.exports = {
    validateEmail,
    validateEmailOTP,
    validateLogin,
    validatePasswordReset
};
