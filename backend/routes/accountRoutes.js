const express = require("express");
const { rateLimit } = require("express-rate-limit");

const { authenticate } = require(
    "../middleware/authMiddleware"
);

const validators = require(
    "../validators/accountValidator"
);

const controller = require(
    "../controllers/accountController"
);

const router = express.Router();

const accountLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: {
        message: "Too many account requests. Try again later."
    }
});

router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
});

router.use(authenticate);

router.patch(
    "/username",
    accountLimiter,
    validators.validateUsernameChange,
    controller.changeUsername
);

router.patch(
    "/password",
    accountLimiter,
    validators.validatePasswordChange,
    controller.changePassword
);

router.get(
    "/sessions",
    controller.getSessions
);

router.delete(
    "/sessions/:sessionId",
    accountLimiter,
    validators.validateSessionId,
    controller.revokeSession
);

router.post(
    "/deactivate",
    accountLimiter,
    validators.validateDeactivation,
    controller.deactivateAccount
);

module.exports = router;
