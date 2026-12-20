const service = require("../services/accountService");

function clearSessionCookie(res) {

    res.clearCookie("prologue_token", {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/"
    });
}

function handleFailure(result, res) {

    const failures = {
        not_found: [
            404,
            "Account or session not found"
        ],
        incorrect_password: [
            403,
            "Current password is incorrect"
        ],
        username_taken: [
            409,
            "Username is already taken"
        ],
        cooldown: [
            409,
            "Username can only be changed once every 30 days"
        ],
        conflict: [
            409,
            "Account changed during this request. Please try again."
        ],
        restricted_role: [
            403,
            "Staff accounts require administrator assistance for deactivation"
        ]
    };

    const failure = failures[result.status] || [
        500,
        "Account operation failed"
    ];

    return res.status(failure[0]).json({
        message: failure[1]
    });
}

async function changeUsername(req, res) {

    const result = await service.changeUsername(
        req.user.id,
        req.body.username
    );

    if (
        result.status !== "success" &&
        result.status !== "unchanged"
    ) {
        return handleFailure(result, res);
    }

    return res.status(200).json({
        message: result.status === "unchanged"
            ? "Username is unchanged"
            : "Username updated successfully",
        username: result.username
    });
}

async function changePassword(req, res) {

    const result = await service.changePassword(
        req.user.id,
        req.body.current_password,
        req.body.new_password
    );

    if (result.status !== "success") {
        return handleFailure(result, res);
    }

    clearSessionCookie(res);

    return res.status(200).json({
        message: "Password changed successfully. Please log in again.",
        login_required: true
    });
}

async function getSessions(req, res) {

    const sessions = await service.getSessions(
        req.user.id,
        req.sessionId
    );

    return res.status(200).json({ sessions });
}

async function revokeSession(req, res) {

    const result = await service.revokeSession(
        req.user.id,
        req.params.sessionId,
        req.sessionId
    );

    if (result.status !== "success") {
        return handleFailure(result, res);
    }

    if (result.current_session_revoked) {
        clearSessionCookie(res);
    }

    return res.status(200).json({
        message: "Session revoked successfully",
        login_required: result.current_session_revoked
    });
}

async function deactivateAccount(req, res) {

    const result = await service.deactivateAccount(
        req.user.id,
        req.body.password,
        req.user.role
    );

    if (result.status !== "success") {
        return handleFailure(result, res);
    }

    clearSessionCookie(res);

    return res.status(200).json({
        message: "Account deactivated successfully",
        login_required: true
    });
}

module.exports = {
    changeUsername,
    changePassword,
    getSessions,
    revokeSession,
    deactivateAccount
};
