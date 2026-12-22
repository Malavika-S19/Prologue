const notifications = require(
    "../models/notificationModel"
);

const ERRORS = {
    INVALID_NOTIFICATION_INPUT: 400,
    INVALID_MEMBERSHIP_INPUT: 400,
    INVALID_LIBRARY_INPUT: 400,
    MEMBERSHIP_FORBIDDEN: 403,
    NOTIFICATION_NOT_FOUND: 404
};

function endpoint(handler) {
    return async (req, res, next) => {
        try {
            const data = await handler(req);

            return res.status(200).json({
                success: true,
                data
            });
        } catch (error) {
            const status = ERRORS[error.code];

            if (!status) return next(error);

            return res.status(status).json({
                success: false,
                code: error.code,
                message: "Notification request failed."
            });
        }
    };
}

const list = endpoint(req =>
    notifications.listNotifications(
        String(req.user.id),
        req.query
    )
);

const unreadCount = endpoint(req =>
    notifications.getUnreadCount(
        String(req.user.id)
    )
);

const markRead = endpoint(req =>
    notifications.markAsRead(
        String(req.user.id),
        req.params.id
    )
);

const markAllRead = endpoint(req =>
    notifications.markAllAsRead(
        String(req.user.id)
    )
);

module.exports = {
    list,
    unreadCount,
    markRead,
    markAllRead
};
