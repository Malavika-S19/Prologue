const { test, mock } = require("node:test");
const assert = require("node:assert/strict");

process.env.NODE_ENV = "test";
process.env.ENABLE_MEMBERSHIP_PAYMENTS = "false";

const config = require("../config/razorpay");

const orderId = "order_Recovery123";
const paymentId = "pay_Recovery123";

const order = {
    id: orderId,
    receipt: "membership_123",
    amount: 10000,
    currency: "INR",
    status: "created"
};

const payment = {
    id: paymentId,
    order_id: orderId,
    amount: 10000,
    currency: "INR",
    status: "captured",
    captured: true,
    amount_refunded: 0,
    refund_status: null
};

let orders = [order];
let payments = [payment];
let fetchedOrder = order;
let fetchedPayment = payment;
let networkFailure = false;
let calls = 0;

mock.method(config, "getPaymentConfig", () => ({
    mode: "test",
    keyId: "rzp_test_Fictional123",
    keySecret: "fictional-secret"
}));

mock.method(config, "getRazorpay", () => ({
    orders: {
        all: async input => {
            calls++;

            assert.equal(
                input.receipt,
                "membership_123"
            );

            if (networkFailure) {
                throw new Error("Mock network error");
            }

            return {
                count: orders.length,
                items: orders
            };
        },

        fetch: async id => {
            calls++;
            assert.equal(id, orderId);
            return fetchedOrder;
        },

        fetchPayments: async id => {
            calls++;
            assert.equal(id, orderId);

            return {
                count: payments.length,
                items: payments
            };
        }
    },

    payments: {
        fetch: async id => {
            assert.equal(id, paymentId);
            return fetchedPayment;
        }
    }
}));

const {
    recoverOrder,
    recoverCapturedPayment
} = require("../services/paymentRecoveryGatewayService");

const input = {
    transactionId: "123",
    amountMinor: 10000,
    currency: "INR"
};

const captureInput = {
    orderId,
    amountMinor: 10000,
    currency: "INR"
};

test("Recover order using stored receipt", async () => {
    const result = await recoverOrder(input);

    assert.equal(result.orderId, orderId);
    assert.equal(result.gatewayStatus, "created");
});

test("Recover existing order by ID", async () => {
    const result = await recoverOrder({
        ...input,
        orderId
    });

    assert.equal(result.orderId, orderId);
});

test("Missing order remains unresolved", async () => {
    orders = [];

    try {
        await assert.rejects(
            recoverOrder(input),
            {
                code:
                    "PAYMENT_ORDER_RECONCILIATION_REQUIRED"
            }
        );
    } finally {
        orders = [order];
    }
});

test("Multiple orders are rejected", async () => {
    orders = [
        order,
        { ...order, id: "order_Other123" }
    ];

    try {
        await assert.rejects(
            recoverOrder(input),
            {
                code:
                    "PAYMENT_ORDER_RECONCILIATION_REQUIRED"
            }
        );
    } finally {
        orders = [order];
    }
});

for (const [label, changes] of [
    ["wrong receipt", { receipt: "membership_999" }],
    ["wrong amount", { amount: 20000 }],
    ["wrong currency", { currency: "USD" }],
    ["invalid ID", { id: "invalid" }],
    ["invalid status", { status: "unknown" }]
]) {
    test("Reject recovered order: " + label, async () => {
        orders = [{ ...order, ...changes }];

        try {
            await assert.rejects(
                recoverOrder(input),
                {
                    code: "PAYMENT_ORDER_RESPONSE_INVALID"
                }
            );
        } finally {
            orders = [order];
        }
    });
}

test("Attempted order can be recovered", async () => {
    fetchedOrder = {
        ...order,
        status: "attempted"
    };

    try {
        const result = await recoverOrder({
            ...input,
            orderId
        });

        assert.equal(
            result.gatewayStatus,
            "attempted"
        );
    } finally {
        fetchedOrder = order;
    }
});

test("Paid order can be recovered", async () => {
    orders = [{ ...order, status: "paid" }];

    try {
        const result = await recoverOrder(input);

        assert.equal(result.gatewayStatus, "paid");
    } finally {
        orders = [order];
    }
});

test("Network failure preserves uncertainty", async () => {
    networkFailure = true;

    try {
        await assert.rejects(
            recoverOrder(input),
            { code: "PAYMENT_GATEWAY_UNAVAILABLE" }
        );
    } finally {
        networkFailure = false;
    }
});

test("Captured payment can be recovered", async () => {
    assert.deepEqual(
        await recoverCapturedPayment(captureInput),
        {
            orderId,
            paymentId,
            amountMinor: 10000,
            currency: "INR",
            mode: "test"
        }
    );
});

test("Missing payment cannot activate membership", async () => {
    payments = [];

    try {
        await assert.rejects(
            recoverCapturedPayment(captureInput),
            { code: "PAYMENT_NOT_CAPTURED" }
        );
    } finally {
        payments = [payment];
    }
});

test("Authorized payment is not captured", async () => {
    payments = [{
        ...payment,
        status: "authorized"
    }];

    try {
        await assert.rejects(
            recoverCapturedPayment(captureInput),
            { code: "PAYMENT_AUTHORIZATION_PENDING" }
        );
    } finally {
        payments = [payment];
    }
});

test("Multiple captured payments are rejected", async () => {
    payments = [
        payment,
        { ...payment, id: "pay_Other123" }
    ];

    try {
        await assert.rejects(
            recoverCapturedPayment(captureInput),
            { code: "PAYMENT_DETAILS_MISMATCH" }
        );
    } finally {
        payments = [payment];
    }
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
        "not captured",
        { captured: false },
        "PAYMENT_DETAILS_MISMATCH"
    ],
    [
        "refunded",
        { amount_refunded: 100 },
        "PAYMENT_REFUNDED"
    ],
    [
        "refund status",
        { refund_status: "partial" },
        "PAYMENT_REFUNDED"
    ]
]) {
    test("Reject recovered payment: " + label, async () => {
        fetchedPayment = {
            ...payment,
            ...changes
        };

        try {
            await assert.rejects(
                recoverCapturedPayment(captureInput),
                { code }
            );
        } finally {
            fetchedPayment = payment;
        }
    });
}

test("Invalid transaction ID prevents gateway access", async () => {
    const before = calls;

    await assert.rejects(
        recoverOrder({
            ...input,
            transactionId: "../123"
        }),
        { code: "INVALID_PAYMENT_INPUT" }
    );

    assert.equal(calls, before);
});

test("Production recovery is prohibited", async () => {
    process.env.NODE_ENV = "production";

    try {
        await assert.rejects(
            recoverOrder(input),
            { code: "PAYMENT_MODE_NOT_ALLOWED" }
        );

        await assert.rejects(
            recoverCapturedPayment(captureInput),
            { code: "PAYMENT_MODE_NOT_ALLOWED" }
        );
    } finally {
        process.env.NODE_ENV = "test";
    }
});

for (const [label, entry, code] of [
    [
        "null entry",
        null,
        "PAYMENT_RESPONSE_INVALID"
    ],
    [
        "unknown status",
        { ...payment, status: "unknown" },
        "PAYMENT_RESPONSE_INVALID"
    ],
    [
        "invalid identifier",
        { ...payment, id: "invalid" },
        "PAYMENT_RESPONSE_INVALID"
    ],
    [
        "wrong order",
        { ...payment, order_id: "order_Other123" },
        "PAYMENT_RESPONSE_INVALID"
    ],
    [
        "wrong amount",
        { ...payment, amount: 1 },
        "PAYMENT_RESPONSE_INVALID"
    ],
    [
        "wrong currency",
        { ...payment, currency: "USD" },
        "PAYMENT_RESPONSE_INVALID"
    ],
    [
        "refunded payment",
        { ...payment, status: "refunded" },
        "PAYMENT_REFUNDED"
    ],
    [
        "partial refund",
        { ...payment, amount_refunded: 100 },
        "PAYMENT_REFUNDED"
    ],
    [
        "refund status",
        { ...payment, refund_status: "partial" },
        "PAYMENT_REFUNDED"
    ]
]) {
    test("Reject malformed payment list: " + label, async () => {
        payments = [entry];

        try {
            await assert.rejects(
                recoverCapturedPayment(captureInput),
                { code }
            );
        } finally {
            payments = [payment];
        }
    });
}

test("Created payment prevents another checkout", async () => {
    payments = [{
        ...payment,
        status: "created",
        captured: false
    }];

    try {
        await assert.rejects(
            recoverCapturedPayment(captureInput),
            { code: "PAYMENT_AUTHORIZATION_PENDING" }
        );
    } finally {
        payments = [payment];
    }
});
