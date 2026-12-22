const Razorpay = require("razorpay");

function fail(code) {
    throw Object.assign(new Error(code), { code });
}

function getPaymentConfig() {
    if (
        process.env.ENABLE_MEMBERSHIP_PAYMENTS !== "true"
    ) {
        fail("MEMBERSHIP_PAYMENTS_DISABLED");
    }

    const mode = process.env.RAZORPAY_MODE;
    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;

    if (mode !== "test") {
        fail("PAYMENT_MODE_NOT_ALLOWED");
    }

    if (
        !keyId ||
        !/^rzp_test_[A-Za-z0-9]+$/.test(keyId) ||
        !keySecret ||
        !keySecret.trim()
    ) {
        fail("PAYMENT_GATEWAY_NOT_CONFIGURED");
    }

    return {
        mode,
        keyId,
        keySecret
    };
}

function getRazorpay() {
    const config = getPaymentConfig();

    return new Razorpay({
        key_id: config.keyId,
        key_secret: config.keySecret
    });
}

module.exports = {
    getPaymentConfig,
    getRazorpay
};
