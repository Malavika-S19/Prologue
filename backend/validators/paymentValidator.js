const {
    validateId
} = require("./membershipValidator");

function invalid() {
    throw Object.assign(
        new Error("Invalid payment input"),
        { code: "INVALID_PAYMENT_INPUT" }
    );
}

function validateOrderRequest(input) {
    const allowed = [
        "planId",
        "requestKey"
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
        typeof input.requestKey !== "string" ||
        !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(
            input.requestKey
        )
    ) {
        invalid();
    }

    return {
        planId: validateId(input.planId),
        requestKey: input.requestKey.toLowerCase()
    };
}

module.exports = {
    validateOrderRequest
};
