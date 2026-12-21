const bcrypt = require("bcryptjs");

const userModel = require("../models/userModel");
const verificationModel = require("../models/emailVerificationModel");
const passwordResetModel = require("../models/passwordResetModel");
const sessionModel = require("../models/sessionModel");
const emailService = require("./emailService");

const { generateToken } = require("../utils/tokenUtils");

const BCRYPT_ROUNDS = 12;

const sendVerification = async (userId, email) => {
    const result = await verificationModel.createVerification(
        userId
    );

    if (!result.success) {
        return {
            sent: false,
            reason: result.reason
        };
    }

    try {
        await emailService.sendOTPEmail(
            email,
            result.otp,
            "email_verification"
        );

        return { sent: true };

    } catch (error) {
        console.error(
            "Verification email delivery failed:",
            error.code || error.name
        );

        return {
            sent: false,
            reason: "delivery_failed"
        };
    }
};

const register = async (data) => {
    const existingEmail = await userModel.findUserByEmail(
        data.email
    );

    const existingUsername = await userModel.findUserByUsername(
        data.username
    );

    if (existingEmail || existingUsername) {
        return {
            success: false,
            reason: "duplicate"
        };
    }

    const passwordHash = await bcrypt.hash(
        data.password,
        BCRYPT_ROUNDS
    );

    const user = await userModel.createUser({
        full_name: data.full_name,
        username: data.username,
        email: data.email,
        password_hash: passwordHash
    });

    const delivery = await sendVerification(
        user.id,
        user.email
    );

    return {
        success: true,
        user,
        emailSent: delivery.sent
    };
};

const verifyEmail = async (email, otp) => {
    const user = await userModel.findUserByEmail(email);

    if (!user) {
        return false;
    }

    return verificationModel.verifyEmail(
        user.id,
        otp
    );
};

const resendVerification = async (email) => {
    const user = await userModel.findUserByEmail(email);

    if (
        !user ||
        user.email_verified_at ||
        user.status !== "active"
    ) {
        return;
    }

    await sendVerification(user.id, user.email);
};

const login = async (identifier, password, userAgent = null) => {
    const user = identifier.includes("@")
        ? await userModel.findUserByEmail(identifier)
        : await userModel.findUserByUsername(identifier);

    // Perform a password comparison even for unknown accounts
    // to reduce account-discovery timing differences.
    const dummyHash =
        "$2b$12$LQv3c1yqBWVHxkd0LHAkCOYz6TtxZ9WRQHfD5v7hxqBkG5Hv.LP4W";

    const validPassword = await bcrypt.compare(
        password,
        user ? user.password_hash : dummyHash
    );

    if (!user || !validPassword) {
        return {
            success: false,
            reason: "invalid_credentials"
        };
    }

    if (user.status !== "active") {
        return {
            success: false,
            reason: "account_unavailable"
        };
    }

    if (!user.email_verified_at) {
        return {
            success: false,
            reason: "email_not_verified"
        };
    }

    const sessionId = await sessionModel.createSession(
        user.id,
        user.password_hash,
        userAgent,
        identifier
    );

    if (!sessionId) {
        return {
            success: false,
            reason: "account_unavailable"
        };
    }

    const token = generateToken(
        user.id,
        sessionId
    );

    const safeUser = await sessionModel.findActiveSession(
        sessionId,
        user.id
    );

    if (!safeUser) {
        await sessionModel.revokeSession(
            sessionId,
            user.id
        );

        return {
            success: false,
            reason: "account_unavailable"
        };
    }

    return {
        success: true,
        token,
        user: safeUser
    };
};

const forgotPassword = async (email) => {
    const user = await userModel.findUserByEmail(email);

    if (
        !user ||
        user.status !== "active" ||
        !user.email_verified_at
    ) {
        return;
    }

    const result = await passwordResetModel.createPasswordReset(
        user.id,
        user.email
    );

    if (!result.success) {
        return;
    }

    try {
        await emailService.sendOTPEmail(
            user.email,
            result.otp,
            "password_reset"
        );
    } catch (error) {
        console.error(
            "Password recovery email delivery failed:",
            error.code || error.name
        );
    }
};

const verifyPasswordResetOTP = async (email, otp) => {
    const user = await userModel.findUserByEmail(email);

    if (!user) {
        return null;
    }

    return passwordResetModel.verifyResetOTP(
        user.id,
        otp,
        user.email
    );
};

const resetPassword = async (resetToken, password) => {
    const passwordHash = await bcrypt.hash(
        password,
        BCRYPT_ROUNDS
    );

    return passwordResetModel.resetPassword(
        resetToken,
        passwordHash
    );
};

const logout = async (userId, sessionId) => {
    await sessionModel.revokeSession(
        sessionId,
        userId
    );
};

const logoutAll = async (userId) => {
    await sessionModel.revokeAllSessions(userId);
};

module.exports = {
    register,
    verifyEmail,
    resendVerification,
    login,
    forgotPassword,
    verifyPasswordResetOTP,
    resetPassword,
    logout,
    logoutAll
};
