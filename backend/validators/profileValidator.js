function validateProfileUpdate(req, res, next) {
    const body = req.body;

    if (!body || typeof body !== "object" || Array.isArray(body)) {
        return res.status(400).json({
            message: "Invalid request body"
        });
    }

    const allowed = [
        "full_name",
        "display_name",
        "bio",
        "website_url"
    ];

    const keys = Object.keys(body);

    if (!keys.length || keys.some(key => !allowed.includes(key))) {
        return res.status(400).json({
            message: "Invalid profile fields"
        });
    }

    const data = {};

    for (const field of ["full_name", "display_name"]) {
        if (body[field] !== undefined) {
            if (typeof body[field] !== "string") {
                return res.status(400).json({
                    message: `Invalid ${field}`
                });
            }

            const value = body[field].trim();

            if (value.length < 2 || value.length > 100) {
                return res.status(400).json({
                    message: `${field} must contain 2 to 100 characters`
                });
            }

            data[field] = value;
        }
    }

    if (body.bio !== undefined) {
        if (
            body.bio !== null &&
            (typeof body.bio !== "string" ||
             body.bio.length > 1000)
        ) {
            return res.status(400).json({
                message: "Biography must not exceed 1000 characters"
            });
        }

        data.bio = body.bio === null
            ? null
            : body.bio.trim();
    }

    if (body.website_url !== undefined) {
        if (body.website_url === null || body.website_url === "") {
            data.website_url = null;

        } else {
            try {
                if (
                    typeof body.website_url !== "string" ||
                    body.website_url.length > 2048
                ) {
                    throw new Error("Invalid URL");
                }

                const url = new URL(body.website_url.trim());

                if (
                    !["http:", "https:"].includes(url.protocol) ||
                    url.username || url.password ||
                    url.href.length > 2048
                ) {
                    throw new Error("Invalid URL");
                }

                data.website_url = url.href;

            } catch {
                return res.status(400).json({
                    message: "Invalid website URL"
                });
            }
        }
    }

    req.body = data;
    next();
}

function validatePrivacyUpdate(req, res, next) {
    const body = req.body;

    const allowed = [
        "is_public",
        "show_reading_activity",
        "show_writing_activity",
        "show_interests"
    ];

    if (!body || typeof body !== "object" || Array.isArray(body)) {
        return res.status(400).json({
            message: "Invalid privacy settings"
        });
    }

    const keys = Object.keys(body);

    if (
        !keys.length ||
        keys.some(key =>
            !allowed.includes(key) ||
            typeof body[key] !== "boolean"
        )
    ) {
        return res.status(400).json({
            message: "Privacy settings must be valid boolean values"
        });
    }

    next();
}

function validateUsername(req, res, next) {
    const username = req.params.username.trim().toLowerCase();

    if (!/^[a-z0-9_]{3,30}$/.test(username)) {
        return res.status(400).json({
            message: "Invalid username"
        });
    }

    req.params.username = username;
    next();
}

module.exports = {
    validateProfileUpdate,
    validatePrivacyUpdate,
    validateUsername
};
