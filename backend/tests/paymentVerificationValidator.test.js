const test = require("node:test");
const assert = require("node:assert/strict");

const {
    validateVerification
} = require("../validators/paymentVerificationValidator");

const valid = {
    transactionId: "1",
    gatewayPaymentId: "pay_Test123",
    signature: "a".repeat(64)
};

test("Valid payment verification input", () => {
    assert.deepEqual(
        validateVerification(valid),
        valid
    );
});

test("Signature is normalized", () => {
    const result = validateVerification({
        ...valid,
        signature: "A".repeat(64)
    });

    assert.equal(
        result.signature,
        "a".repeat(64)
    );
});

const invalid = [
    null,
    [],
    {},
    { ...valid, transactionId: "0" },
    { ...valid, transactionId: "-1" },
    { ...valid, transactionId: 1 },
    { ...valid, gatewayPaymentId: "" },
    { ...valid, gatewayPaymentId: "order_Test" },
    { ...valid, gatewayPaymentId: null },
    { ...valid, signature: "" },
    { ...valid, signature: "a".repeat(63) },
    { ...valid, signature: "a".repeat(65) },
    { ...valid, signature: "z".repeat(64) },
    { ...valid, signature: null },
    { ...valid, amountMinor: 1 },
    { ...valid, status: "verified" },
    { ...valid, membershipId: "2" },
    { ...valid, userId: "2" },
    { ...valid, orderId: "order_Fake" },
    { ...valid, currency: "USD" },
    { ...valid, gatewayMode: "live" },
    { ...valid, expiresAt: "2099-01-01" }
];

for (const [index, input] of invalid.entries()) {
    test("Reject invalid verification " + index, () => {
        assert.throws(
            () => validateVerification(input),
            error => [
                "INVALID_PAYMENT_INPUT",
                "INVALID_MEMBERSHIP_INPUT"
            ].includes(error.code)
        );
    });
}
