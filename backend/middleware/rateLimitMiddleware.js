const { rateLimit } = require("express-rate-limit");

const createLimiter = (windowMs, limit, message) => {
    return rateLimit({
        windowMs,
        limit,
        standardHeaders: "draft-7",
        legacyHeaders: false,
        message: { message }
    });
};

const registrationLimiter = createLimiter(
    60 * 60 * 1000,
    10,
    "Too many registration requests. Try again later."
);

const loginLimiter = createLimiter(
    15 * 60 * 1000,
    10,
    "Too many login attempts. Try again later."
);

const otpLimiter = createLimiter(
    15 * 60 * 1000,
    20,
    "Too many verification requests. Try again later."
);

const resendLimiter = createLimiter(
    60 * 60 * 1000,
    10,
    "Too many OTP requests. Try again later."
);

const passwordResetLimiter = createLimiter(
    60 * 60 * 1000,
    10,
    "Too many password recovery requests. Try again later."
);

module.exports = {
    registrationLimiter,
    loginLimiter,
    otpLimiter,
    resendLimiter,
    passwordResetLimiter
};
