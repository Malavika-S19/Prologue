const {
    getPaymentConfig,
    getRazorpay
} = require("../config/razorpay");

const {
    validOrderId,
    validPaymentId,
    fetchPayment
} = require("./paymentGatewayService");

function fail(code) {
    throw Object.assign(new Error(code), { code });
}

function checkConfig() {
    if (process.env.NODE_ENV === "production") {
        fail("PAYMENT_MODE_NOT_ALLOWED");
    }

    return getPaymentConfig();
}

async function recoverOrder({
    transactionId,
    amountMinor,
    currency,
    orderId = null
}) {
    checkConfig();

    if (
        typeof transactionId !== "string" ||
        !/^[1-9][0-9]{0,19}$/.test(transactionId) ||
        !Number.isSafeInteger(amountMinor) ||
        amountMinor < 100 ||
        amountMinor > 4294967295 ||
        currency !== "INR" ||
        (orderId !== null && !validOrderId(orderId))
    ) {
        fail("INVALID_PAYMENT_INPUT");
    }

    const receipt = "membership_" + transactionId;
    const gateway = getRazorpay();

    let order;

    if (orderId) {
        try {
            order = await gateway.orders.fetch(orderId);
        } catch {
            fail("PAYMENT_GATEWAY_UNAVAILABLE");
        }
    } else {
        let response;

        try {
            response = await gateway.orders.all({
                receipt,
                count: 100,
                skip: 0
            });
        } catch {
            fail("PAYMENT_GATEWAY_UNAVAILABLE");
        }

        if (
            !response ||
            !Array.isArray(response.items) ||
            response.count !== response.items.length
        ) {
            fail("PAYMENT_ORDER_RESPONSE_INVALID");
        }

        if (response.items.length !== 1) {
            fail("PAYMENT_ORDER_RECONCILIATION_REQUIRED");
        }

        order = response.items[0];
    }

    if (
        !order ||
        !validOrderId(order.id) ||
        (orderId && order.id !== orderId) ||
        order.receipt !== receipt ||
        order.amount !== amountMinor ||
        order.currency !== currency ||
        !["created", "attempted", "paid"].includes(
            order.status
        )
    ) {
        fail("PAYMENT_ORDER_RESPONSE_INVALID");
    }

    return {
        orderId: order.id,
        amountMinor: order.amount,
        currency: order.currency,
        gatewayStatus: order.status
    };
}

async function recoverCapturedPayment({
    orderId,
    amountMinor,
    currency
}) {
    const config = checkConfig();

    if (
        !validOrderId(orderId) ||
        !Number.isSafeInteger(amountMinor) ||
        amountMinor < 100 ||
        amountMinor > 4294967295 ||
        currency !== "INR"
    ) {
        fail("INVALID_PAYMENT_INPUT");
    }

    const gateway = getRazorpay();

    let response;

    try {
        response = await gateway.orders.fetchPayments(
            orderId
        );
    } catch {
        fail("PAYMENT_GATEWAY_UNAVAILABLE");
    }

    if (
        !response ||
        !Array.isArray(response.items) ||
        response.count !== response.items.length
    ) {
        fail("PAYMENT_RESPONSE_INVALID");
    }

    for (const payment of response.items) {
        if (
            !payment ||
            !validPaymentId(payment.id) ||
            payment.order_id !== orderId ||
            payment.amount !== amountMinor ||
            payment.currency !== currency ||
            !["created", "authorized", "captured",
              "failed", "refunded"].includes(payment.status)
        ) {
            fail("PAYMENT_RESPONSE_INVALID");
        }

        if (
            payment.status === "refunded" ||
            Number(payment.amount_refunded || 0) > 0 ||
            payment.refund_status
        ) {
            fail("PAYMENT_REFUNDED");
        }
    }

    if (response.items.some(payment =>
        payment && ["created", "authorized"].includes(payment.status)
    )) {
        fail("PAYMENT_AUTHORIZATION_PENDING");
    }

    const captured = response.items.filter(
        payment => payment &&
            payment.status === "captured"
    );

    if (captured.length === 0) {
        fail("PAYMENT_NOT_CAPTURED");
    }

    if (captured.length !== 1) {
        fail("PAYMENT_DETAILS_MISMATCH");
    }

    const candidate = captured[0];

    if (!validPaymentId(candidate.id)) {
        fail("PAYMENT_RESPONSE_INVALID");
    }

    const payment = await fetchPayment(candidate.id);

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
        fail("PAYMENT_DETAILS_MISMATCH");
    }

    if (
        payment.amount_refunded !== 0 ||
        payment.refund_status
    ) {
        fail("PAYMENT_REFUNDED");
    }

    return {
        orderId,
        paymentId: payment.id,
        amountMinor,
        currency,
        mode: config.mode
    };
}

module.exports = {
    recoverOrder,
    recoverCapturedPayment
};
