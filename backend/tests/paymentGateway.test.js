const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

const {
    getPaymentConfig
} = require("../config/razorpay");

const {
    validOrderId,
    validPaymentId,
    verifySignature,
    createOrder
} = require("../services/paymentGatewayService");

const orderId = "order_Test123";
const paymentId = "pay_Test456";
const secret = "fictional-test-secret";

const signature = crypto
    .createHmac("sha256", secret)
    .update(orderId + "|" + paymentId)
    .digest("hex");

test("Valid Razorpay order ID", () => {
    assert.equal(validOrderId(orderId), true);
});

test("Valid Razorpay payment ID", () => {
    assert.equal(validPaymentId(paymentId), true);
});

test("Order ID rejects payment ID", () => {
    assert.equal(validOrderId(paymentId), false);
});

test("Payment ID rejects order ID", () => {
    assert.equal(validPaymentId(orderId), false);
});

test("Valid signature is accepted", () => {
    assert.equal(
        verifySignature(
            orderId, paymentId, signature, secret
        ),
        true
    );
});

test("Wrong secret is rejected", () => {
    assert.equal(
        verifySignature(
            orderId, paymentId, signature, "wrong"
        ),
        false
    );
});

test("Changed order ID is rejected", () => {
    assert.equal(
        verifySignature(
            "order_Other", paymentId, signature, secret
        ),
        false
    );
});

test("Changed payment ID is rejected", () => {
    assert.equal(
        verifySignature(
            orderId, "pay_Other", signature, secret
        ),
        false
    );
});

for (const value of [
    "",
    null,
    undefined,
    "invalid",
    "z".repeat(64),
    "0".repeat(63),
    "0".repeat(65),
    "0".repeat(64)
]) {
    test("Reject invalid signature: " + String(value), () => {
        assert.equal(
            verifySignature(
                orderId, paymentId, value, secret
            ),
            false
        );
    });
}

test("Disabled payments reject gateway access", () => {
    process.env.ENABLE_MEMBERSHIP_PAYMENTS = "false";

    assert.throws(getPaymentConfig, {
        code: "MEMBERSHIP_PAYMENTS_DISABLED"
    });
});

test("Live mode is prohibited", () => {
    process.env.ENABLE_MEMBERSHIP_PAYMENTS = "true";
    process.env.RAZORPAY_MODE = "live";

    assert.throws(getPaymentConfig, {
        code: "PAYMENT_MODE_NOT_ALLOWED"
    });
});

test("Missing credentials are rejected", () => {
    process.env.ENABLE_MEMBERSHIP_PAYMENTS = "true";
    process.env.RAZORPAY_MODE = "test";
    process.env.RAZORPAY_KEY_ID = "";
    process.env.RAZORPAY_KEY_SECRET = "";

    assert.throws(getPaymentConfig, {
        code: "PAYMENT_GATEWAY_NOT_CONFIGURED"
    });
});

test("Live key cannot be used in test mode", () => {
    process.env.RAZORPAY_KEY_ID = "rzp_live_Fake123";
    process.env.RAZORPAY_KEY_SECRET = secret;

    assert.throws(getPaymentConfig, {
        code: "PAYMENT_GATEWAY_NOT_CONFIGURED"
    });
});

test("Test configuration is accepted", () => {
    process.env.RAZORPAY_KEY_ID = "rzp_test_Fake123";
    process.env.RAZORPAY_KEY_SECRET = secret;

    const config = getPaymentConfig();

    assert.equal(config.mode, "test");
});

const order = {
    amountMinor: 10000,
    currency: "INR",
    receipt: "test_receipt"
};

const invalidOrders = [
    { amountMinor: 0 },
    { amountMinor: -100 },
    { amountMinor: 99 },
    { amountMinor: 100.5 },
    { amountMinor: "10000" },
    { currency: "USD" },
    { receipt: "" },
    { receipt: "A".repeat(41) },
    { receipt: "<script>" }
];

for (const [index, changes] of invalidOrders.entries()) {
    test("Reject invalid order " + index, async () => {
        await assert.rejects(
            createOrder({
                ...order,
                ...changes
            }),
            { code: "INVALID_PAYMENT_INPUT" }
        );
    });
}

test("Disabled gateway cannot create order", async () => {
    process.env.ENABLE_MEMBERSHIP_PAYMENTS = "false";

    await assert.rejects(
        createOrder(order),
        { code: "MEMBERSHIP_PAYMENTS_DISABLED" }
    );
});
