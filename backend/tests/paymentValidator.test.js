const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

const {
    validateOrderRequest
} = require("../validators/paymentValidator");

const valid = {
    planId: "1",
    requestKey: crypto.randomUUID()
};

test("Valid payment order request", () => {
    assert.deepEqual(
        validateOrderRequest(valid),
        valid
    );
});

test("Request key is normalized", () => {
    assert.equal(
        validateOrderRequest({
            ...valid,
            requestKey: valid.requestKey.toUpperCase()
        }).requestKey,
        valid.requestKey
    );
});

const invalidInputs = [
    null,
    [],
    {},
    { ...valid, planId: "0" },
    { ...valid, planId: "-1" },
    { ...valid, planId: 1 },
    { ...valid, requestKey: "" },
    { ...valid, requestKey: "invalid" },
    { ...valid, requestKey: null },
    { ...valid, amountMinor: 1 },
    { ...valid, currency: "USD" },
    { ...valid, status: "verified" },
    { ...valid, userId: "2" },
    { ...valid, membershipId: "2" },
    { ...valid, purpose: "activation" },
    { ...valid, gatewayMode: "live" },
    { ...valid, orderId: "order_fake" },
    { ...valid, paymentId: "pay_fake" },
    { ...valid, billingPeriod: "yearly" }
];

for (const [index, input] of invalidInputs.entries()) {
    test("Reject invalid payment input " + index, () => {
        assert.throws(
            () => validateOrderRequest(input),
            error => [
                "INVALID_PAYMENT_INPUT",
                "INVALID_MEMBERSHIP_INPUT"
            ].includes(error.code)
        );
    });
}
