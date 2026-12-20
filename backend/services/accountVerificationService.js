const bcrypt = require("bcryptjs");
const crypto = require("node:crypto");

const accountModel = require("../models/accountModel");
const emailChangeModel = require("../models/emailChangeModel");
const reactivationModel = require("../models/reactivationModel");
const emailService = require("./emailService");

const dummyHash = bcrypt.hashSync(
    crypto.randomBytes(32).toString("hex"),
    12
);

async function requestEmailChange(
    userId,
    currentPassword,
    newEmail
) {
    const user = await accountModel.getAccount(userId);

    if (!user) {
        return { status: "unavailable" };
    }

    const valid = await bcrypt.compare(
        currentPassword,
        user.password_hash
    );

    if (!valid) {
        return { status: "incorrect_password" };
    }

    const result = await emailChangeModel.createEmailChange(
        userId,
        user.password_hash,
        newEmail
    );

    if (result.status !== "success") {
        return { status: result.status };
    }

    try {
        await emailService.sendOTPEmail(
            result.new_email,
            result.otp,
            "email_change"
        );
    } catch (error) {
        console.error(
            "Email change OTP delivery failed:",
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

async function verifyEmailChange(
    userId,
    currentPassword,
    otp
) {
    const user = await accountModel.getAccount(userId);

    if (!user) {
        return { status: "unavailable" };
    }

    const valid = await bcrypt.compare(
        currentPassword,
        user.password_hash
    );

    if (!valid) {
        return { status: "incorrect_password" };
    }

    const result = await emailChangeModel.verifyEmailChange(
        userId,
        user.password_hash,
        otp
    );

    if (result.status !== "success") {
        return { status: result.status };
    }

    let notificationSent = true;

    try {
        await emailService.sendEmailChangeNotification(
            result.old_email
        );
    } catch (error) {
        notificationSent = false;

        console.error(
            "Email change security notification failed:",
            error.code || error.name
        );
    }

    return {
        status: "success",
        email: result.new_email,
        notification_sent: notificationSent,
        login_required: true
    };
}

async function requestReactivation(email, password) {
    const user =
        await reactivationModel.getReactivationAccount(email);

    const valid = await bcrypt.compare(
        password,
        user ? user.password_hash : dummyHash
    );

    const genericResponse = {
        status: "accepted",
        expires_in: 300,
        resend_after: 60
    };

    if (!user || !valid) {
        return genericResponse;
    }

    const result =
        await reactivationModel.createReactivation(
            user.id,
            user.password_hash,
            email
        );

    if (result.status === "success") {
        try {
            await emailService.sendOTPEmail(
                result.email,
                result.otp,
                "account_reactivation"
            );
        } catch (error) {
            console.error(
                "Reactivation OTP delivery failed:",
                error.code || error.name
            );
        }
    }

    return genericResponse;
}

async function verifyReactivation(email, password, otp) {
    const user =
        await reactivationModel.getReactivationAccount(email);

    const valid = await bcrypt.compare(
        password,
        user ? user.password_hash : dummyHash
    );

    if (!user || !valid) {
        return { status: "invalid_verification" };
    }

    const result =
        await reactivationModel.verifyReactivation(
            user.id,
            user.password_hash,
            otp,
            email
        );

    if (result.status !== "success") {
        return { status: "invalid_verification" };
    }

    return {
        status: "success",
        login_required: true
    };
}

module.exports = {
    requestEmailChange,
    verifyEmailChange,
    requestReactivation,
    verifyReactivation
};
