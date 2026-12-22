const {
    createMembershipOrder
} = require("../services/paymentOrderService");

const {
    validateId
} = require("../validators/membershipValidator");

const {
    verifyMembershipPayment
} = require("../services/paymentVerificationService");

const errors = {
    PAYMENT_SIGNATURE_INVALID: 400,
    PAYMENT_NOT_CAPTURED: 409,
    PAYMENT_AUTHORIZATION_PENDING: 409,
    PAYMENT_REFUNDED: 409,
    PAYMENT_GATEWAY_UNAVAILABLE: 503,
    PAYMENT_RESPONSE_INVALID: 502,
    INVALID_PAYMENT_INPUT: 400,
    INVALID_MEMBERSHIP_INPUT: 400,
    INVALID_LIBRARY_INPUT: 400,
    MEMBERSHIP_FORBIDDEN: 403,
    MEMBERSHIP_SUSPENDED: 403,
    MEMBERSHIP_NOT_REGISTERED: 409,
    MEMBERSHIP_PLAN_UNAVAILABLE: 409,
    PAYMENT_PLAN_AMOUNT_INVALID: 409,
    PAYMENT_REQUEST_CONFLICT: 409,
    PAYMENT_ALREADY_PENDING: 409,
    PAYMENT_REQUEST_ALREADY_USED: 409,
    PAYMENT_INVALID_STATE: 409,
    PAYMENT_NOT_FOUND: 404,
    PAYMENT_DETAILS_MISMATCH: 409,
    PAYMENT_MODE_NOT_ALLOWED: 503,
    MEMBERSHIP_PAYMENTS_DISABLED: 503,
    PAYMENT_GATEWAY_NOT_CONFIGURED: 503,
    PAYMENT_ORDER_RECONCILIATION_REQUIRED: 409,
    PAYMENT_ORDER_CREATION_UNCERTAIN: 503,
    PAYMENT_ORDER_RESPONSE_INVALID: 502
};

function endpoint(handler) {
    return async (req, res, next) => {
        try {
            await handler(req, res);
        } catch (error) {
            if (error.code === "ER_DUP_ENTRY") {
                return res.status(409).json({
                    success: false,
                    code: "PAYMENT_RESOURCE_CONFLICT"
                });
            }

            if (errors[error.code]) {
                return res.status(errors[error.code]).json({
                    success: false,
                    code: error.code,
                    message: error.code
                        .toLowerCase()
                        .replaceAll("_", " ")
                });
            }

            next(error);
        }
    };
}

const createOrder = endpoint(async (req, res) => {
    const userId = validateId(String(req.user.id));

    const result = await createMembershipOrder(
        userId,
        req.body
    );

    res.status(200).json({
        success: true,
        data: result
    });
});

const verifyPayment = endpoint(async (req, res) => {
    const userId = validateId(String(req.user.id));

    const result = await verifyMembershipPayment(
        userId,
        req.body
    );

    res.status(200).json({
        success: true,
        data: result
    });
});

const {
    recoverMembershipPayment
} = require("../services/paymentRecoveryService");

const recoverPayment = endpoint(async (req, res) => {
    const userId = validateId(String(req.user.id));

    const result = await recoverMembershipPayment(
        userId,
        req.body
    );

    res.status(200).json({
        success: true,
        data: result
    });
});

module.exports = {
    recoverPayment,
    verifyPayment,
    endpoint,
    createOrder
};
