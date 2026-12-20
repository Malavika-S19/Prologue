const express = require("express");
const { rateLimit } = require("express-rate-limit");
const { authenticate } = require("../middleware/authMiddleware");

const validator = require("../validators/accountDeletionValidator");
const controller = require("../controllers/accountDeletionController");

const router = express.Router();

router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
});

function createLimiter(limit, windowMs) {
    return rateLimit({
        limit,
        windowMs,
        standardHeaders: "draft-7",
        legacyHeaders: false,
        message: {
            message: "Too many requests. Please try again later."
        }
    });
}

router.post(
    "/deletion/request",
    createLimiter(10, 60 * 60 * 1000),
    authenticate,
    validator.validateDeletionRequest,
    controller.requestDeletion
);

router.post(
    "/deletion/verify",
    createLimiter(20, 15 * 60 * 1000),
    authenticate,
    validator.validateDeletionVerification,
    controller.verifyDeletion
);

module.exports = router;

router.post(
    "/deletion/cancel/request",
    createLimiter(10, 60 * 60 * 1000),
    validator.validateCancellationRequest,
    controller.requestCancellation
);

router.post(
    "/deletion/cancel/verify",
    createLimiter(20, 15 * 60 * 1000),
    validator.validateCancellationVerification,
    controller.verifyCancellation
);
