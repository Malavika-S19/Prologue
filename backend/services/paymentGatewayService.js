const crypto = require("node:crypto");

const {
    getPaymentConfig,
    getRazorpay
} = require("../config/razorpay");

function fail(code) {
    throw Object.assign(new Error(code), { code });
}

function validOrderId(value) {
    return typeof value === "string" &&
        /^order_[A-Za-z0-9]{1,90}$/.test(value);
}

function validPaymentId(value) {
    return typeof value === "string" &&
        /^pay_[A-Za-z0-9]{1,90}$/.test(value);
}

function verifySignature(
    orderId,
    paymentId,
    signature,
    secret
) {
    if (
        !validOrderId(orderId) ||
        !validPaymentId(paymentId) ||
        typeof signature !== "string" ||
        !/^[a-fA-F0-9]{64}$/.test(signature) ||
        typeof secret !== "string" ||
        !secret.trim()
    ) {
        return false;
    }

    const expected = crypto
        .createHmac("sha256", secret)
        .update(orderId + "|" + paymentId)
        .digest();

    const supplied = Buffer.from(signature, "hex");

    return crypto.timingSafeEqual(
        expected,
        supplied
    );
}

async function createOrder({
    amountMinor,
    currency,
    receipt
}) {
    if (
        !Number.isSafeInteger(amountMinor) ||
        amountMinor < 100 ||
        amountMinor > 4294967295 ||
        currency !== "INR" ||
        typeof receipt !== "string" ||
        !/^[A-Za-z0-9_-]{1,40}$/.test(receipt)
    ) {
        fail("INVALID_PAYMENT_INPUT");
    }

    const gateway = getRazorpay();

    let order;

    try {
        order = await gateway.orders.create({
            amount: amountMinor,
            currency,
            receipt,
            partial_payment: false
        });
    } catch {
        fail("PAYMENT_ORDER_CREATION_UNCERTAIN");
    }

    if (
        !order ||
        !validOrderId(order.id) ||
        order.amount !== amountMinor ||
        order.currency !== currency ||
        order.receipt !== receipt ||
        order.status !== "created"
    ) {
        fail("PAYMENT_ORDER_RESPONSE_INVALID");
    }

    return {
        orderId: order.id,
        amountMinor: order.amount,
        currency: order.currency
    };
}

async function fetchPayment(paymentId) {
    if (!validPaymentId(paymentId)) {
        fail("INVALID_PAYMENT_INPUT");
    }

    const gateway = getRazorpay();

    let payment;

    try {
        payment = await gateway.payments.fetch(
            paymentId
        );
    } catch {
        fail("PAYMENT_GATEWAY_UNAVAILABLE");
    }

    if (
        !payment ||
        payment.id !== paymentId
    ) {
        fail("PAYMENT_RESPONSE_INVALID");
    }

    return payment;
}

async function verifyCapturedPayment({
    orderId,
    paymentId,
    signature,
    amountMinor,
    currency
}) {
    const config = getPaymentConfig();

    if (!verifySignature(
        orderId,
        paymentId,
        signature,
        config.keySecret
    )) {
        fail("PAYMENT_SIGNATURE_INVALID");
    }

    const payment = await fetchPayment(paymentId);

    if (
        payment.order_id !== orderId ||
        payment.amount !== amountMinor ||
        payment.currency !== currency
    ) {
        fail("PAYMENT_DETAILS_MISMATCH");
    }

    if (
        payment.status !== "captured" ||
        payment.captured !== true
    ) {
        fail("PAYMENT_NOT_CAPTURED");
    }

    if (
        payment.amount_refunded !== 0 ||
        payment.refund_status
    ) {
        fail("PAYMENT_REFUNDED");
    }

    return {
        orderId,
        paymentId,
        amountMinor,
        currency,
        mode: config.mode
    };
}

module.exports = {
    validOrderId,
    validPaymentId,
    verifySignature,
    createOrder,
    fetchPayment,
    verifyCapturedPayment
};
