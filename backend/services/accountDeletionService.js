const bcrypt = require("bcryptjs");
const accounts = require("../models/accountModel");
const deletion = require("../models/accountDeletionModel");
const emailService = require("./emailService");

async function requestDeletion(userId, password) {
    return { status: "deletion_disabled" };

    const user = await accounts.getAccount(userId);

    if (!user) {
        return { status: "unavailable" };
    }

    if (!await bcrypt.compare(password, user.password_hash)) {
        return { status: "incorrect_password" };
    }

    const result = await deletion.createDeletionRequest(
        userId, user.password_hash, user.email
    );

    if (result.status !== "success") {
        return { status: result.status };
    }

    try {
        await emailService.sendOTPEmail(
            result.email,
            result.otp,
            "account_deletion"
        );
    } catch (error) {
        console.error(
            "Deletion OTP delivery failed:",
            error.code || error.name
        );

        return { status: "delivery_failed" };
    }

    return {
        status: "success",
        expires_in: 300,
        resend_after: 60
    };
}

async function verifyDeletion(userId, password, otp) {
    return { status: "deletion_disabled" };

    const user = await accounts.getAccount(userId);

    if (!user) {
        return { status: "unavailable" };
    }

    if (!await bcrypt.compare(password, user.password_hash)) {
        return { status: "incorrect_password" };
    }

    return deletion.verifyDeletionRequest(
        userId,
        user.password_hash,
        user.email,
        otp
    );
}

module.exports = {
    requestDeletion,
    verifyDeletion
};

const cancellation = require(
    "../models/accountDeletionCancellationModel"
);

const dummyHash = bcrypt.hashSync(
    require("node:crypto").randomBytes(32).toString("hex"),
    12
);

async function requestCancellation(email, password) {
    const accepted = {
        status: "accepted",
        expires_in: 300,
        resend_after: 60
    };

    const user = await cancellation.getCancellationAccount(email);

    const valid = await bcrypt.compare(
        password,
        user ? user.password_hash : dummyHash
    );

    if (!user || !valid) {
        return accepted;
    }

    const result = await cancellation.createCancellationRequest(
        user.id,
        user.password_hash,
        user.email
    );

    if (result.status === "success") {
        try {
            await emailService.sendOTPEmail(
                result.email,
                result.otp,
                "account_deletion_cancellation"
            );
        } catch (error) {
            console.error(
                "Cancellation OTP delivery failed:",
                error.code || error.name
            );
        }
    }

    return accepted;
}

async function verifyCancellation(email, password, otp) {
    const user = await cancellation.getCancellationAccount(email);

    const valid = await bcrypt.compare(
        password,
        user ? user.password_hash : dummyHash
    );

    if (!user || !valid) {
        return { status: "invalid_verification" };
    }

    const result = await cancellation.verifyCancellation(
        user.id,
        user.password_hash,
        user.email,
        otp
    );

    if (result.status !== "success") {
        return { status: "invalid_verification" };
    }

    return {
        status: "success",
        login_required: true
    };
}

module.exports.requestCancellation = requestCancellation;
module.exports.verifyCancellation = verifyCancellation;
