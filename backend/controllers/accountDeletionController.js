const service = require("../services/accountDeletionService");

function handleFailure(res, result) {
    const failures = {
        deletion_disabled: [503, "Permanent account deletion is temporarily unavailable."],
        payment_pending: [409, "Resolve pending membership payments before deleting your account."],
        unavailable: [403, "Account deletion is unavailable."],
        incorrect_password: [403, "Incorrect current password."],
        already_scheduled: [409, "Account deletion is already scheduled."],
        cooldown: [429, "Please wait before requesting another OTP."],
        invalid_otp: [400, "Invalid or expired OTP."],
        delivery_failed: [503, "Unable to deliver verification email."]
    };

    const [status, message] = failures[result.status] ||
        [500, "Unable to process deletion request."];

    return res.status(status).json({ message });
}

async function requestDeletion(req, res) {
    const result = await service.requestDeletion(
        req.user.id,
        req.body.current_password
    );

    if (result.status !== "success") {
        return handleFailure(res, result);
    }

    return res.status(200).json({
        message: "Account deletion verification code sent.",
        expires_in: result.expires_in,
        resend_after: result.resend_after
    });
}

async function verifyDeletion(req, res) {
    const result = await service.verifyDeletion(
        req.user.id,
        req.body.current_password,
        req.body.otp
    );

    if (result.status !== "success") {
        return handleFailure(res, result);
    }

    res.clearCookie("prologue_token", {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/"
    });

    return res.status(200).json({
        message: "Account deletion scheduled.",
        delete_after: result.delete_after,
        waiting_period_days: 7,
        account_status: "deactivated"
    });
}

module.exports = {
    requestDeletion,
    verifyDeletion
};

async function requestCancellation(req, res) {
    const result = await service.requestCancellation(
        req.body.email,
        req.body.password
    );

    return res.status(200).json({
        message: "If the account is eligible, a cancellation verification code will be sent.",
        expires_in: result.expires_in,
        resend_after: result.resend_after
    });
}

async function verifyCancellation(req, res) {
    const result = await service.verifyCancellation(
        req.body.email,
        req.body.password,
        req.body.otp
    );

    if (result.status !== "success") {
        return res.status(400).json({
            message: "Invalid or expired cancellation verification."
        });
    }

    res.clearCookie("prologue_token", {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/"
    });

    return res.status(200).json({
        message: "Account deletion cancelled successfully.",
        account_status: "active",
        login_required: true
    });
}

module.exports.requestCancellation = requestCancellation;
module.exports.verifyCancellation = verifyCancellation;
