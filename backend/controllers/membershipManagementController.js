const history = require(
    "../models/membershipHistoryModel"
);

const admin = require(
    "../models/membershipAdminModel"
);

const {
    validateId
} = require("../validators/membershipValidator");

const {
    endpoint
} = require("./membershipController");

function userId(req) {
    return validateId(String(req.user.id));
}

function respond(res, data) {
    res.json({
        success: true,
        data
    });
}

const myPayments = endpoint(async (req, res) => {
    respond(res, await history.listPayments(
        userId(req),
        req.query.page
    ));
});

const myRenewals = endpoint(async (req, res) => {
    respond(res, await history.listRenewals(
        userId(req),
        req.query.page
    ));
});

const adminPayments = endpoint(async (req, res) => {
    respond(res, await history.listPayments(
        userId(req),
        req.query.page,
        true
    ));
});

const adminRenewals = endpoint(async (req, res) => {
    respond(res, await history.listRenewals(
        userId(req),
        req.query.page,
        true
    ));
});

const listMembers = endpoint(async (req, res) => {
    respond(res, await admin.listMembers(
        userId(req),
        req.query
    ));
});

const getMember = endpoint(async (req, res) => {
    respond(res, await admin.getMember(
        userId(req),
        validateId(req.params.id)
    ));
});

const changeStatus = endpoint(async (req, res) => {
    respond(res, await admin.changeStatus(
        userId(req),
        validateId(req.params.id),
        req.body
    ));
});

module.exports = {
    myPayments,
    myRenewals,
    adminPayments,
    adminRenewals,
    listMembers,
    getMember,
    changeStatus
};
