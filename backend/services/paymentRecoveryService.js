const {
    getPaymentConfig
} = require("../config/razorpay");

const {
    validateId
} = require("../validators/membershipValidator");

const {
    getRecoveryTarget
} = require("../models/paymentRecoveryModel");

const {
    attachGatewayOrder
} = require("../models/paymentOrderModel");

const {
    applyVerifiedPayment
} = require("../models/paymentVerificationModel");

const {
    recoverOrder,
    recoverCapturedPayment
} = require("./paymentRecoveryGatewayService");

function fail(code) {
    throw Object.assign(new Error(code), { code });
}

async function recoverMembershipPayment(
    userId,
    input
) {
    if (process.env.NODE_ENV === "production") {
        fail("PAYMENT_MODE_NOT_ALLOWED");
    }

    const config = getPaymentConfig();

    if (
        !input ||
        typeof input !== "object" ||
        Array.isArray(input) ||
        Object.keys(input).length !== 1 ||
        !Object.hasOwn(input, "transactionId")
    ) {
        fail("INVALID_PAYMENT_INPUT");
    }

    const transactionId = validateId(
        input.transactionId
    );

    const target = await getRecoveryTarget(
        userId,
        transactionId
    );

    if (target.gatewayMode !== config.mode) {
        fail("PAYMENT_MODE_NOT_ALLOWED");
    }

    const amountMinor = Number(target.amountMinor);

    const order = await recoverOrder({
        transactionId,
        amountMinor,
        currency: target.currency,
        orderId: target.orderId
    });

    if (target.status === "creating") {
        await attachGatewayOrder(
            userId,
            transactionId,
            order
        );
    }

    let verified;

    try {
        verified = await recoverCapturedPayment({
            orderId: order.orderId,
            amountMinor,
            currency: target.currency
        });
    } catch (error) {
        if (
            error.code !== "PAYMENT_NOT_CAPTURED" ||
            target.status === "verified" ||
            order.gatewayStatus === "paid"
        ) {
            throw error;
        }

        const current = await getRecoveryTarget(
            userId,
            transactionId
        );

        if (current.status !== "created") {
            fail("PAYMENT_INVALID_STATE");
        }

        return {
            transactionId,
            paymentStatus: "created",
            paymentRequired: true,
            checkout: {
                paymentId: transactionId,
                orderId: current.orderId,
                planId: current.planId,
                amountMinor,
                currency: current.currency,
                purpose: current.purpose,
                status: current.status,
                gatewayMode: current.gatewayMode,
                keyId: config.keyId
            }
        };
    }

    return applyVerifiedPayment(
        userId,
        transactionId,
        verified
    );
}

module.exports = {
    recoverMembershipPayment
};
