const express = require("express");
const { rateLimit } = require("express-rate-limit");

const { authenticate } = require(
    "../middleware/authMiddleware"
);

const validator = require(
    "../validators/accountVerificationValidator"
);

const controller = require(
    "../controllers/accountVerificationController"
);

const router = express.Router();

router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
});

function createLimiter(limit, windowMs) {
    return rateLimit({
        windowMs,
        limit,
        standardHeaders: "draft-7",
        legacyHeaders: false,
        message: {
            message: "Too many requests. Please try again later."
        }
    });
}

const emailRequestLimiter =
    createLimiter(10, 60 * 60 * 1000);

const emailVerifyLimiter =
    createLimiter(20, 15 * 60 * 1000);

const reactivationRequestLimiter =
    createLimiter(10, 60 * 60 * 1000);

const reactivationVerifyLimiter =
    createLimiter(20, 15 * 60 * 1000);

router.post(
    "/email-change/request",
    emailRequestLimiter,
    authenticate,
    validator.validateEmailChangeRequest,
    controller.requestEmailChange
);

router.post(
    "/email-change/verify",
    emailVerifyLimiter,
    authenticate,
    validator.validateEmailChangeVerification,
    controller.verifyEmailChange
);

router.post(
    "/reactivation/request",
    reactivationRequestLimiter,
    validator.validateReactivationRequest,
    controller.requestReactivation
);

router.post(
    "/reactivation/verify",
    reactivationVerifyLimiter,
    validator.validateReactivationVerification,
    controller.verifyReactivation
);

module.exports = router;
