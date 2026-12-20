const service = require(
    "../services/accountVerificationService"
);

function handleFailure(res, status) {
    const errors = {
        unavailable: [
            409,
            "Account is unavailable. Please try again."
        ],
        incorrect_password: [
            403,
            "Incorrect current password."
        ],
        unchanged: [
            400,
            "New email must differ from your current email."
        ],
        email_taken: [
            409,
            "Email address is already registered."
        ],
        cooldown: [
            429,
            "Please wait before requesting another OTP."
        ],
        invalid_otp: [
            400,
            "Invalid or expired verification code."
        ],
        delivery_failed: [
            503,
            "Unable to send verification email. Please try again later."
        ],
        invalid_verification: [
            400,
            "Invalid or expired reactivation details."
        ]
    };

    const [code, message] = errors[status] || [
        500,
        "Unable to complete the request."
    ];

    return res.status(code).json({ message });
}

function clearSessionCookie(res) {
    res.clearCookie("prologue_token", {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/"
    });
}

async function requestEmailChange(req, res) {
    const result = await service.requestEmailChange(
        req.user.id,
        req.body.current_password,
        req.body.new_email
    );

    if (result.status !== "success") {
        return handleFailure(res, result.status);
    }

    return res.status(200).json({
        message: "Verification code sent to your new email.",
        expires_in: result.expires_in,
        resend_after: result.resend_after
    });
}

async function verifyEmailChange(req, res) {
    const result = await service.verifyEmailChange(
        req.user.id,
        req.body.current_password,
        req.body.otp
    );

    if (result.status !== "success") {
        return handleFailure(res, result.status);
    }

    clearSessionCookie(res);

    return res.status(200).json({
        message: "Email changed successfully. Please log in again.",
        email: result.email,
        notification_sent: result.notification_sent,
        login_required: true
    });
}

async function requestReactivation(req, res) {
    const result = await service.requestReactivation(
        req.body.email,
        req.body.password
    );

    return res.status(200).json({
        message: "If your account is eligible, a verification code will be sent.",
        expires_in: result.expires_in,
        resend_after: result.resend_after
    });
}

async function verifyReactivation(req, res) {
    const result = await service.verifyReactivation(
        req.body.email,
        req.body.password,
        req.body.otp
    );

    if (result.status !== "success") {
        return handleFailure(res, result.status);
    }

    clearSessionCookie(res);

    return res.status(200).json({
        message: "Account reactivated successfully. Please log in.",
        login_required: true
    });
}

module.exports = {
    requestEmailChange,
    verifyEmailChange,
    requestReactivation,
    verifyReactivation
};
