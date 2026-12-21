const authService = require("../services/authService");

const {
    setAuthCookie,
    clearAuthCookie
} = require("../utils/cookieUtils");

const register = async (req, res) => {
    const result = await authService.register(req.body);

    if (!result.success) {
        return res.status(409).json({
            message: "Email or username already exists."
        });
    }

    return res.status(201).json({
        message: result.emailSent
            ? "Registration successful. Check your email for the OTP."
            : "Account created. Email delivery failed. Please request another OTP.",
        user: result.user,
        email_sent: result.emailSent,
        verification_required: true
    });
};

const verifyEmail = async (req, res) => {
    const { email, otp } = req.body;

    const verified = await authService.verifyEmail(
        email,
        otp
    );

    if (!verified) {
        return res.status(400).json({
            message: "Invalid, expired or unavailable OTP."
        });
    }

    return res.status(200).json({
        message: "Email verified successfully. You can now log in."
    });
};

const resendOTP = async (req, res) => {
    await authService.resendVerification(
        req.body.email
    );

    return res.status(200).json({
        message:
            "If the account is eligible, a verification code will be sent."
    });
};

const login = async (req, res) => {
    const { identifier, password } = req.body;

    const result = await authService.login(
        identifier,
        password,
        req.get("User-Agent")
    );

    if (!result.success) {
        if (result.reason === "email_not_verified") {
            return res.status(403).json({
                message: "Please verify your email before logging in.",
                verification_required: true
            });
        }

        if (result.reason === "account_unavailable") {
            return res.status(403).json({
                message: "Account is unavailable."
            });
        }

        return res.status(401).json({
            message: "Invalid login credentials."
        });
    }

    setAuthCookie(res, result.token);

    return res.status(200).json({
        message: "Login successful.",
        user: result.user
    });
};

const forgotPassword = async (req, res) => {
    await authService.forgotPassword(
        req.body.email
    );

    return res.status(200).json({
        message:
            "If an eligible account exists, a recovery code will be sent."
    });
};

const verifyResetOTP = async (req, res) => {
    const { email, otp } = req.body;

    const resetToken =
        await authService.verifyPasswordResetOTP(
            email,
            otp
        );

    if (!resetToken) {
        return res.status(400).json({
            message: "Invalid, expired or unavailable recovery code."
        });
    }

    res.set("Cache-Control", "no-store");

    return res.status(200).json({
        message: "Recovery code verified.",
        reset_token: resetToken,
        expires_in: 600
    });
};

const resetPassword = async (req, res) => {
    const { reset_token, password } = req.body;

    const success = await authService.resetPassword(
        reset_token,
        password
    );

    if (!success) {
        return res.status(400).json({
            message: "Invalid or expired password reset token."
        });
    }

    clearAuthCookie(res);

    return res.status(200).json({
        message:
            "Password reset successfully. Please log in again."
    });
};

const me = (req, res) => {
    return res.status(200).json({
        user: req.user
    });
};

const logout = async (req, res) => {
    await authService.logout(
        req.user.id,
        req.sessionId
    );

    clearAuthCookie(res);

    return res.status(200).json({
        message: "Logged out successfully."
    });
};

const logoutAll = async (req, res) => {
    await authService.logoutAll(
        req.user.id
    );

    clearAuthCookie(res);

    return res.status(200).json({
        message: "Logged out from all devices."
    });
};

module.exports = {
    register,
    verifyEmail,
    resendOTP,
    login,
    forgotPassword,
    verifyResetOTP,
    resetPassword,
    me,
    logout,
    logoutAll
};
