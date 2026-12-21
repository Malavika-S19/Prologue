const { verifyToken } = require("../utils/tokenUtils");

const { COOKIE_NAME } = require("../utils/cookieUtils");

const {
    updateSessionActivity
} = require("../models/sessionSettingsModel");

const {
    findActiveSession
} = require("../models/sessionModel");

const authenticate = async (req, res, next) => {
    try {
        const token = req.cookies?.[COOKIE_NAME];

        if (!token) {
            return res.status(401).json({
                message: "Authentication required."
            });
        }

        let payload;

        try {
            payload = verifyToken(token);
        } catch (error) {
            if (
                error.name === "JsonWebTokenError" ||
                error.name === "TokenExpiredError" ||
                error.name === "NotBeforeError"
            ) {
                return res.status(401).json({
                    message: "Invalid or expired session."
                });
            }

            throw error;
        }

        if (
            typeof payload.sub !== "string" ||
            !/^[1-9][0-9]{0,19}$/.test(payload.sub) ||
            typeof payload.sid !== "string" ||
            !/^[a-f0-9]{64}$/.test(payload.sid)
        ) {
            return res.status(401).json({
                message: "Invalid session."
            });
        }

        const user = await findActiveSession(
            payload.sid,
            payload.sub
        );

        if (!user) {
            return res.status(401).json({
                message: "Session expired or access revoked."
            });
        }

        req.user = user;
        req.sessionId = payload.sid;

        try {
            await updateSessionActivity(
                user.id,
                payload.sid
            );
        } catch (activityError) {
            console.error(
                "Session activity update failed:",
                activityError.code || activityError.name
            );
        }

        next();

    } catch (error) {
        next(error);
    }
};

module.exports = { authenticate };
