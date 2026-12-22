const {
    getPaymentConfig
} = require("../config/razorpay");

const {
    validateVerification
} = require("../validators/paymentVerificationValidator");

const {
    verifyCapturedPayment
} = require("./paymentGatewayService");

const {
    getVerificationTarget,
    applyVerifiedPayment
} = require("../models/paymentVerificationModel");

function fail(code) {
    throw Object.assign(new Error(code), { code });
}

async function verifyMembershipPayment(
    userId,
    input
) {
    if (process.env.NODE_ENV === "production") {
        fail("PAYMENT_MODE_NOT_ALLOWED");
    }

    const config = getPaymentConfig();

    const data = validateVerification(input);

    const target = await getVerificationTarget(
        userId,
        data.transactionId
    );

    if (target.gatewayMode !== config.mode) {
        fail("PAYMENT_MODE_NOT_ALLOWED");
    }

    if (
        target.status === "verified" &&
        target.gatewayPaymentId !== data.gatewayPaymentId
    ) {
        fail("PAYMENT_DETAILS_MISMATCH");
    }

    const verified = await verifyCapturedPayment({
        orderId: target.orderId,
        paymentId: data.gatewayPaymentId,
        signature: data.signature,
        amountMinor: Number(target.amountMinor),
        currency: target.currency
    });

    return applyVerifiedPayment(
        userId,
        data.transactionId,
        verified
    );
}

module.exports = {
    verifyMembershipPayment
};
