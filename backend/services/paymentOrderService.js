const {
    getPaymentConfig
} = require("../config/razorpay");

const {
    reserveOrder,
    attachGatewayOrder
} = require("../models/paymentOrderModel");

const {
    createOrder
} = require("./paymentGatewayService");

function fail(code) {
    throw Object.assign(new Error(code), { code });
}

function checkoutResponse(payment, keyId) {
    return {
        paymentId: payment.paymentId,
        orderId: payment.orderId,
        planId: payment.planId,
        amountMinor: Number(payment.amountMinor),
        currency: payment.currency,
        purpose: payment.purpose,
        status: payment.status,
        gatewayMode: payment.gatewayMode,
        keyId
    };
}

async function createMembershipOrder(userId, input) {
    const config = getPaymentConfig();

    if (process.env.NODE_ENV === "production") {
        fail("PAYMENT_MODE_NOT_ALLOWED");
    }

    const payment = await reserveOrder(
        userId,
        input,
        config.mode
    );

    if (!payment.newlyReserved) {
        if (payment.status === "created") {
            return checkoutResponse(
                payment,
                config.keyId
            );
        }

        if (payment.status === "creating") {
            fail("PAYMENT_ORDER_RECONCILIATION_REQUIRED");
        }

        fail("PAYMENT_REQUEST_ALREADY_USED");
    }

    const gatewayOrder = await createOrder({
        amountMinor: Number(payment.amountMinor),
        currency: payment.currency,
        receipt: "membership_" + payment.paymentId
    });

    const saved = await attachGatewayOrder(
        userId,
        payment.paymentId,
        gatewayOrder
    );

    return checkoutResponse(
        saved,
        config.keyId
    );
}

module.exports = {
    createMembershipOrder
};
