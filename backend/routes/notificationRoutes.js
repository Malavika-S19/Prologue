const express = require("express");
const { rateLimit } = require("express-rate-limit");

const {
    authenticate
} = require("../middleware/authMiddleware");

const controller = require(
    "../controllers/notificationController"
);

const router = express.Router();

router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
});

router.use(authenticate);

const writeLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        code: "NOTIFICATION_RATE_LIMIT",
        message: "Too many notification requests."
    }
});

router.get(
    "/",
    controller.list
);

router.get(
    "/unread-count",
    controller.unreadCount
);

router.patch(
    "/read-all",
    writeLimit,
    controller.markAllRead
);

router.patch(
    "/:id/read",
    writeLimit,
    controller.markRead
);

module.exports = router;
