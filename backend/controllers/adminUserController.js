"use strict";

const model = require("../models/adminUserModel");

const errorStatuses = {
    INVALID_ADMIN_INPUT: 400,
    INVALID_LIBRARY_INPUT: 400,
    ADMIN_FORBIDDEN: 403,
    ADMIN_SELF_ACTION_FORBIDDEN: 403,
    ADMIN_TARGET_PROTECTED: 403,
    ADMIN_USER_NOT_FOUND: 404,
    ADMIN_INVALID_STATUS_TRANSITION: 409,
    ADMIN_USER_PAYMENT_PENDING: 409
};

function endpoint(handler) {
    return async (req, res, next) => {
        try {
            const result = await handler(req);

            return res.status(200).json({
                success: true,
                data: result
            });

        } catch (error) {
            const status = errorStatuses[error.code];

            if (status) {
                return res.status(status).json({
                    success: false,
                    code: error.code,
                    message: "Administrator request failed."
                });
            }

            return next(error);
        }
    };
}

function rejectQuery(req) {
    if (Object.keys(req.query).length) {
        const error = new Error("Invalid query.");
        error.code = "INVALID_ADMIN_INPUT";
        throw error;
    }
}

const listUsers = endpoint(req =>
    model.listUsers(
        String(req.user.id),
        req.query
    )
);

const getUser = endpoint(req => {
    rejectQuery(req);

    return model.getUser(
        String(req.user.id),
        req.params.id
    );
});

const changeStatus = endpoint(req => {
    rejectQuery(req);

    return model.changeUserStatus(
        String(req.user.id),
        req.params.id,
        req.body
    );
});

module.exports = {
    listUsers,
    getUser,
    changeStatus
};
