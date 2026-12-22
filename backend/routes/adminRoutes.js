"use strict";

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

const controller = require(
    "../controllers/adminDashboardController"
);

const router = express.Router();

const adminReadLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 120,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: {
        success: false,
        message: "Too many administrator requests."
    }
});

router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
});

router.use(
    authenticate,
    allowRoles("admin")
);

router.get(
    "/dashboard",
    adminReadLimiter,
    controller.dashboard
);

const userController = require(
    "../controllers/adminUserController"
);

const adminWriteLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: {
        success: false,
        message: "Too many administrator write requests."
    }
});

router.get(
    "/users",
    adminReadLimiter,
    userController.listUsers
);

router.get(
    "/users/:id",
    adminReadLimiter,
    userController.getUser
);

router.patch(
    "/users/:id/status",
    adminWriteLimiter,
    userController.changeStatus
);

module.exports = router;
