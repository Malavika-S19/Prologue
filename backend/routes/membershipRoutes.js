const express = require("express");

const {
    rateLimit
} = require("express-rate-limit");

const {
    authenticate
} = require("../middleware/authMiddleware");

const {
    allowRoles
} = require("../middleware/roleMiddleware");

const membership = require(
    "../controllers/membershipController"
);

const plans = require(
    "../controllers/membershipPlanController"
);

const router = express.Router();
const admin = express.Router();

const registrationLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false
});

const adminWriteLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 60,
    standardHeaders: true,
    legacyHeaders: false
});

router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
});

router.get("/plans", plans.listPublic);

router.get(
    "/terms-version",
    membership.getTermsVersion
);

router.post(
    "/register",
    authenticate,
    registrationLimit,
    membership.register
);

router.get(
    "/me",
    authenticate,
    membership.getMine
);

admin.use(
    authenticate,
    allowRoles("admin")
);

admin.get("/plans", plans.listAdmin);

admin.post(
    "/plans",
    adminWriteLimit,
    plans.create
);

admin.put(
    "/plans/:id",
    adminWriteLimit,
    plans.update
);

const payments = require("../controllers/paymentController");

const paymentWriteLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false
});

router.post(
    "/payments/orders",
    authenticate,
    paymentWriteLimit,
    payments.createOrder
);

router.post(
    "/payments/verify",
    authenticate,
    paymentWriteLimit,
    payments.verifyPayment
);

const management = require(
    "../controllers/membershipManagementController"
);

const membershipManagementLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 60,
    standardHeaders: true,
    legacyHeaders: false
});

router.get(
    "/me/payments",
    authenticate,
    management.myPayments
);

router.get(
    "/me/renewals",
    authenticate,
    management.myRenewals
);

admin.get(
    "/members",
    management.listMembers
);

admin.get(
    "/members/:id",
    management.getMember
);

admin.get(
    "/payments",
    management.adminPayments
);

admin.get(
    "/renewals",
    management.adminRenewals
);

admin.patch(
    "/members/:id/status",
    membershipManagementLimit,
    management.changeStatus
);

router.post(
    "/payments/recover",
    authenticate,
    paymentWriteLimit,
    payments.recoverPayment
);

router.use("/admin", admin);

module.exports = router;
