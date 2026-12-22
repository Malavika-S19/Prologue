const {
    validateId
} = require("./membershipValidator");

const {
    validPaymentId
} = require("../services/paymentGatewayService");

function invalid() {
    throw Object.assign(
        new Error("Invalid payment verification input"),
        { code: "INVALID_PAYMENT_INPUT" }
    );
}

function validateVerification(input) {
    const allowed = [
        "transactionId",
        "gatewayPaymentId",
        "signature"
    ];

    if (
        !input ||
        typeof input !== "object" ||
        Array.isArray(input) ||
        Object.keys(input).some(
            key => !allowed.includes(key)
        )
    ) {
        invalid();
    }

    if (
        !validPaymentId(input.gatewayPaymentId) ||
        typeof input.signature !== "string" ||
        !/^[a-fA-F0-9]{64}$/.test(input.signature)
    ) {
        invalid();
    }

    return {
        transactionId: validateId(input.transactionId),
        gatewayPaymentId: input.gatewayPaymentId,
        signature: input.signature.toLowerCase()
    };
}

module.exports = {
    validateVerification
};
