const bcrypt = require("bcryptjs");
const accountModel = require("../models/accountModel");
const sessionModel = require("../models/sessionSettingsModel");
const { hashToken } = require("../utils/tokenUtils");

async function changeUsername(userId, username) {

    return accountModel.changeUsername(
        userId,
        username
    );
}

async function changePassword(
    userId,
    currentPassword,
    newPassword
) {

    const account = await accountModel.getAccount(userId);

    if (!account) {
        return { status: "not_found" };
    }

    const valid = await bcrypt.compare(
        currentPassword,
        account.password_hash
    );

    if (!valid) {
        return { status: "incorrect_password" };
    }

    const newHash = await bcrypt.hash(newPassword, 12);

    const updated = await accountModel.changePassword(
        userId,
        account.password_hash,
        newHash
    );

    return {
        status: updated ? "success" : "conflict"
    };
}

async function getSessions(userId, currentSessionId) {

    return sessionModel.getActiveSessions(
        userId,
        currentSessionId
    );
}

async function revokeSession(
    userId,
    selectedSessionId,
    currentSessionId
) {

    const revoked = await sessionModel.revokeSelectedSession(
        userId,
        selectedSessionId
    );

    if (!revoked) {
        return { status: "not_found" };
    }

    return {
        status: "success",
        current_session_revoked:
            selectedSessionId === hashToken(currentSessionId)
    };
}

async function deactivateAccount(userId, password, role) {

    if (role !== "user") {
        return { status: "restricted_role" };
    }

    const account = await accountModel.getAccount(userId);

    if (!account) {
        return { status: "not_found" };
    }

    const valid = await bcrypt.compare(
        password,
        account.password_hash
    );

    if (!valid) {
        return { status: "incorrect_password" };
    }

    const updated = await accountModel.deactivateAccount(
        userId,
        account.password_hash
    );

    return {
        status: updated ? "success" : "conflict"
    };
}

module.exports = {
    changeUsername,
    changePassword,
    getSessions,
    revokeSession,
    deactivateAccount
};
