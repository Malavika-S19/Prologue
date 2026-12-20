const validateRegistration = (req, res, next) => {
    const {
        full_name,
        username,
        email,
        password,
        confirm_password
    } = req.body || {};

    // 1. Check required fields
    if (
        typeof full_name !== "string" ||
        typeof username !== "string" ||
        typeof email !== "string" ||
        typeof password !== "string" ||
        typeof confirm_password !== "string"
    ) {
        return res.status(400).json({
            message: "All registration fields are required."
        });
    }

    // 2. Normalize input
    const cleanName = full_name.trim();
    const cleanUsername = username.trim().toLowerCase();
    const cleanEmail = email.trim().toLowerCase();

    // 3. Validate full name
    if (cleanName.length < 2 || cleanName.length > 100) {
        return res.status(400).json({
            message: "Full name must contain 2 to 100 characters."
        });
    }

    // 4. Validate username
    const usernameRegex = /^[a-zA-Z0-9_]{3,30}$/;

    if (!usernameRegex.test(cleanUsername)) {
        return res.status(400).json({
            message: "Username must contain 3 to 30 letters, numbers or underscores."
        });
    }

    // 5. Validate email
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (
        cleanEmail.length > 254 ||
        !emailRegex.test(cleanEmail)
    ) {
        return res.status(400).json({
            message: "Please enter a valid email address."
        });
    }

    // 6. Validate password length
    if (
        password.length < 8 ||
        Buffer.byteLength(password, "utf8") > 72
    ) {
        return res.status(400).json({
            message: "Password must contain at least 8 characters and must not exceed 72 bytes."
        });
    }

    // 7. Validate password complexity
    const hasUppercase = /[A-Z]/.test(password);
    const hasLowercase = /[a-z]/.test(password);
    const hasNumber = /[0-9]/.test(password);
    const hasSpecial = /[^a-zA-Z0-9\s]/.test(password);

    if (
        !hasUppercase ||
        !hasLowercase ||
        !hasNumber ||
        !hasSpecial
    ) {
        return res.status(400).json({
            message: "Password must include an uppercase letter, a lowercase letter, a number and a special character."
        });
    }

    // 8. Check password confirmation
    if (password !== confirm_password) {
        return res.status(400).json({
            message: "Passwords do not match."
        });
    }

    // 9. Pass only validated fields
    req.body = {
        full_name: cleanName,
        username: cleanUsername,
        email: cleanEmail,
        password
    };

    // 10. Continue to the controller
    next();
};

module.exports = {
    validateRegistration
};