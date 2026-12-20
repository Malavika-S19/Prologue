const express = require("express");

const controller = require("../controllers/authController");

const {
    validateRegistration
} = require("../validators/authValidator");

const {
    validateEmail,
    validateEmailOTP,
    validateLogin,
    validatePasswordReset
} = require("../validators/authRequestValidator");

const {
    authenticate
} = require("../middleware/authMiddleware");

const {
    csrfProtection
} = require("../middleware/csrfMiddleware");

const {
    registrationLimiter,
    loginLimiter,
    otpLimiter,
    resendLimiter,
    passwordResetLimiter
} = require("../middleware/rateLimitMiddleware");

const router = express.Router();

router.use(csrfProtection);

router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
});

router.post(
    "/register",
    registrationLimiter,
    validateRegistration,
    controller.register
);

router.post(
    "/verify-email",
    otpLimiter,
    validateEmailOTP,
    controller.verifyEmail
);

router.post(
    "/resend-otp",
    resendLimiter,
    validateEmail,
    controller.resendOTP
);

router.post(
    "/login",
    loginLimiter,
    validateLogin,
    controller.login
);

router.post(
    "/forgot-password",
    passwordResetLimiter,
    validateEmail,
    controller.forgotPassword
);

router.post(
    "/verify-reset-otp",
    otpLimiter,
    validateEmailOTP,
    controller.verifyResetOTP
);

router.post(
    "/reset-password",
    passwordResetLimiter,
    validatePasswordReset,
    controller.resetPassword
);

router.get(
    "/me",
    authenticate,
    controller.me
);

router.post(
    "/logout",
    authenticate,
    controller.logout
);

router.post(
    "/logout-all",
    authenticate,
    controller.logoutAll
);

module.exports = router;
