require("dotenv").config({
    path: require("path").resolve(__dirname, "../.env"),
    quiet: true
});

const crypto = require("node:crypto");

// OTP configuration
const OTP_EXPIRY_MINUTES = 5;
const OTP_MAX_ATTEMPTS = 5;
const OTP_RESEND_SECONDS = 60;

// Generate a secure six-digit OTP
const generateOTP = () => {
    return crypto.randomInt(0, 1000000)
        .toString()
        .padStart(6, "0");
};

// Protect the OTP using HMAC-SHA256
const hashOTP = (otp, userId, purpose) => {
    const secret = process.env.OTP_SECRET;

    if (!secret || !/^[a-fA-F0-9]{128}$/.test(secret)) {
        throw new Error("OTP_SECRET is missing or invalid.");
    }

    if (!/^\d{6}$/.test(otp)) {
        throw new Error("Invalid OTP format.");
    }

    if (!["email_verification", "password_reset", "email_change", "account_reactivation", "account_deletion", "account_deletion_cancellation"].includes(purpose)) {
        throw new Error("Invalid OTP purpose.");
    }

    return crypto
        .createHmac("sha256", Buffer.from(secret, "hex"))
        .update(JSON.stringify([String(userId), purpose, otp]))
        .digest("hex");
};

// Compare entered OTP with stored hash
const verifyOTP = (otp, storedHash, userId, purpose) => {
    if (
        typeof otp !== "string" ||
        !/^\d{6}$/.test(otp) ||
        typeof storedHash !== "string" ||
        !/^[a-fA-F0-9]{64}$/.test(storedHash)
    ) {
        return false;
    }

    const enteredHash = hashOTP(otp, userId, purpose);

    return crypto.timingSafeEqual(
        Buffer.from(enteredHash, "hex"),
        Buffer.from(storedHash, "hex")
    );
};

// Calculate OTP expiry time
const getOTPExpiry = () => {
    return new Date(
        Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000
    );
};

// Check whether an OTP has expired
const isOTPExpired = (expiresAt) => {
    const expiry = new Date(expiresAt).getTime();

    return !Number.isFinite(expiry) ||
        Date.now() >= expiry;
};

module.exports = {
    generateOTP,
    hashOTP,
    verifyOTP,
    getOTPExpiry,
    isOTPExpired,
    OTP_EXPIRY_MINUTES,
    OTP_MAX_ATTEMPTS,
    OTP_RESEND_SECONDS
};
