const membershipModel = require(
    "../models/membershipModel"
);

const {
    validateId
} = require("../validators/membershipValidator");

const errors = {
    MEMBERSHIP_NOT_FOUND: 404,
    MEMBERSHIP_INVALID_STATE: 409,
    MEMBERSHIP_PAYMENT_PENDING: 409,
    INVALID_MEMBERSHIP_INPUT: 400,
    INVALID_LIBRARY_INPUT: 400,
    MEMBERSHIP_FORBIDDEN: 403,
    MEMBERSHIP_PLAN_NOT_FOUND: 404,
    MEMBERSHIP_ALREADY_REGISTERED: 409,
    MEMBERSHIP_PLAN_PERIOD_IMMUTABLE: 409,
    MEMBERSHIP_TERMS_OUTDATED: 409,
    MEMBERSHIP_TERMS_NOT_CONFIGURED: 503
};

function endpoint(handler) {
    return async (req, res, next) => {
        try {
            await handler(req, res);
        } catch (error) {
            if (error.code === "ER_DUP_ENTRY") {
                return res.status(409).json({
                    success: false,
                    code: "MEMBERSHIP_RESOURCE_CONFLICT",
                    message: "Membership record already exists."
                });
            }

            const status = errors[error.code];

            if (status) {
                return res.status(status).json({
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

const register = endpoint(async (req, res) => {
    const userId = validateId(String(req.user.id));

    const result =
        await membershipModel.registerMembership(
            userId,
            req.body
        );

    res.status(201).json({
        success: true,
        message: "Membership registration completed. Payment required.",
        data: result
    });
});

const getMine = endpoint(async (req, res) => {
    const userId = validateId(String(req.user.id));

    const result =
        await membershipModel.getMembership(userId);

    res.json({
        success: true,
        data: result
    });
});

const getTermsVersion = endpoint(async (req, res) => {
    const version =
        process.env.MEMBERSHIP_TERMS_VERSION;

    if (!version || !version.trim()) {
        throw Object.assign(
            new Error("Membership terms unavailable"),
            { code: "MEMBERSHIP_TERMS_NOT_CONFIGURED" }
        );
    }

    res.json({
        success: true,
        data: {
            termsVersion: version
        }
    });
});

module.exports = {
    endpoint,
    register,
    getMine,
    getTermsVersion
};
