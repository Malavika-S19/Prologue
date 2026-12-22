const { test, mock } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

process.env.NODE_ENV = "test";
process.env.ENABLE_MEMBERSHIP_PAYMENTS = "false";

const config = require("../config/razorpay");

const secret = "fictional-mock-secret";
const orderId = "order_Mock123";
const paymentId = "pay_Mock456";

const orderInput = {
    amountMinor: 10000,
    currency: "INR",
    receipt: "membership_123"
};

const validOrder = {
    id: orderId,
    amount: 10000,
    currency: "INR",
    receipt: "membership_123",
    status: "created"
};

const validPayment = {
    id: paymentId,
    order_id: orderId,
    amount: 10000,
    currency: "INR",
    status: "captured",
    captured: true,
    amount_refunded: 0,
    refund_status: null
};

let orderResponse = validOrder;
let paymentResponse = validPayment;
let orderFailure = false;
let paymentFailure = false;
let orderCalls = 0;
let paymentCalls = 0;
let lastOrderInput;

mock.method(config, "getPaymentConfig", () => ({
    mode: "test",
    keyId: "rzp_test_Fictional123",
    keySecret: secret
}));

mock.method(config, "getRazorpay", () => ({
    orders: {
        create: async input => {
            orderCalls++;
            lastOrderInput = input;

            if (orderFailure) {
                throw new Error("Mock network failure");
            }

            return orderResponse;
        }
    },
    payments: {
        fetch: async id => {
            paymentCalls++;

            assert.equal(id, paymentId);

            if (paymentFailure) {
                throw new Error("Mock network failure");
            }

            return paymentResponse;
        }
    }
}));

const {
    createOrder,
    fetchPayment,
    verifyCapturedPayment
} = require("../services/paymentGatewayService");

const verificationInput = {
    orderId,
    paymentId,
    signature: crypto
        .createHmac("sha256", secret)
        .update(orderId + "|" + paymentId)
        .digest("hex"),
    amountMinor: 10000,
    currency: "INR"
};

test("Valid gateway order is accepted", async () => {
    orderResponse = validOrder;

    assert.deepEqual(
        await createOrder(orderInput),
        {
            orderId,
            amountMinor: 10000,
            currency: "INR"
        }
    );
});

test("Gateway receives server-controlled order fields", async () => {
    await createOrder(orderInput);

    assert.deepEqual(lastOrderInput, {
        amount: 10000,
        currency: "INR",
        receipt: "membership_123",
        partial_payment: false
    });
});

test("Invalid order never reaches gateway", async () => {
    const before = orderCalls;

    await assert.rejects(
        createOrder({
            ...orderInput,
            amountMinor: 1
        }),
        { code: "INVALID_PAYMENT_INPUT" }
    );

    assert.equal(orderCalls, before);
});

for (const [label, response] of [
    ["missing order", null],
    ["invalid order ID", {
        ...validOrder, id: "invalid"
    }],
    ["wrong amount", {
        ...validOrder, amount: 20000
    }],
    ["wrong currency", {
        ...validOrder, currency: "USD"
    }],
    ["wrong receipt", {
        ...validOrder, receipt: "membership_999"
    }],
    ["wrong status", {
        ...validOrder, status: "paid"
    }]
]) {
    test("Reject order response: " + label, async () => {
        orderResponse = response;

        try {
            await assert.rejects(
                createOrder(orderInput),
                { code: "PAYMENT_ORDER_RESPONSE_INVALID" }
            );
        } finally {
            orderResponse = validOrder;
        }
    });
}

test("Order network failure remains uncertain", async () => {
    orderFailure = true;

    try {
        await assert.rejects(
            createOrder(orderInput),
            { code: "PAYMENT_ORDER_CREATION_UNCERTAIN" }
        );
    } finally {
        orderFailure = false;
    }
});

test("Valid payment response is accepted", async () => {
    paymentResponse = validPayment;

    assert.deepEqual(
        await fetchPayment(paymentId),
        validPayment
    );
});

test("Invalid payment ID never reaches gateway", async () => {
    const before = paymentCalls;

    await assert.rejects(
        fetchPayment("invalid"),
        { code: "INVALID_PAYMENT_INPUT" }
    );

    assert.equal(paymentCalls, before);
});

test("Payment network failure is handled", async () => {
    paymentFailure = true;

    try {
        await assert.rejects(
            fetchPayment(paymentId),
            { code: "PAYMENT_GATEWAY_UNAVAILABLE" }
        );
    } finally {
        paymentFailure = false;
    }
});

for (const response of [
    null,
    { ...validPayment, id: "pay_Other123" }
]) {
    test("Invalid payment response rejected", async () => {
        paymentResponse = response;

        try {
            await assert.rejects(
                fetchPayment(paymentId),
                { code: "PAYMENT_RESPONSE_INVALID" }
            );
        } finally {
            paymentResponse = validPayment;
        }
    });
}

test("Captured payment is verified successfully", async () => {
    assert.deepEqual(
        await verifyCapturedPayment(verificationInput),
        {
            orderId,
            paymentId,
            amountMinor: 10000,
            currency: "INR",
            mode: "test"
        }
    );
});

test("Invalid signature prevents gateway request", async () => {
    const before = paymentCalls;

    await assert.rejects(
        verifyCapturedPayment({
            ...verificationInput,
            signature: "0".repeat(64)
        }),
        { code: "PAYMENT_SIGNATURE_INVALID" }
    );

    assert.equal(paymentCalls, before);
});

for (const [label, changes, code] of [
    [
        "wrong order",
        { order_id: "order_Other123" },
        "PAYMENT_DETAILS_MISMATCH"
    ],
    [
        "wrong amount",
        { amount: 1 },
        "PAYMENT_DETAILS_MISMATCH"
    ],
    [
        "wrong currency",
        { currency: "USD" },
        "PAYMENT_DETAILS_MISMATCH"
    ],
    [
        "authorized only",
        { status: "authorized" },
        "PAYMENT_NOT_CAPTURED"
    ],
    [
        "failed payment",
        { status: "failed" },
        "PAYMENT_NOT_CAPTURED"
    ],
    [
        "capture flag false",
        { captured: false },
        "PAYMENT_NOT_CAPTURED"
    ],
    [
        "capture flag missing",
        { captured: undefined },
        "PAYMENT_NOT_CAPTURED"
    ],
    [
        "partial refund",
        { amount_refunded: 100 },
        "PAYMENT_REFUNDED"
    ],
    [
        "full refund",
        { amount_refunded: 10000 },
        "PAYMENT_REFUNDED"
    ],
    [
        "refund status present",
        { refund_status: "partial" },
        "PAYMENT_REFUNDED"
    ],
    [
        "refund amount missing",
        { amount_refunded: undefined },
        "PAYMENT_REFUNDED"
    ]
]) {
    test("Reject captured payment: " + label, async () => {
        paymentResponse = {
            ...validPayment,
            ...changes
        };

        try {
            await assert.rejects(
                verifyCapturedPayment(verificationInput),
                { code }
            );
        } finally {
            paymentResponse = validPayment;
        }
    });
}
