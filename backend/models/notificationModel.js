const {
    transaction,
    checkIds,
    fail
} = require("./storyBookmarkModel");

const {
    lockVerifiedUser
} = require("./membershipModel");

const {
    validateNotification,
    validateFilters
} = require("../validators/notificationValidator");

const PAGE_SIZE = 20;

const notificationFields = `
    CAST(id AS CHAR) AS notificationId,
    type,
    title,
    message,
    CAST(reference_id AS CHAR) AS referenceId,
    read_at AS readAt,
    created_at AS createdAt
`;

async function insertNotification(connection, input) {
    const data = validateNotification(input);

    await connection.execute(
        `INSERT INTO notifications (
            user_id,
            type,
            title,
            message,
            reference_id,
            deduplication_key,
            created_at
        ) VALUES (?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())
        ON DUPLICATE KEY UPDATE id = id`,
        [
            data.userId,
            data.type,
            data.title,
            data.message,
            data.referenceId,
            data.deduplicationKey
        ]
    );

    const [rows] = await connection.execute(
        `SELECT ${notificationFields}
         FROM notifications
         WHERE user_id = ?
         AND deduplication_key = ?
         FOR UPDATE`,
        [data.userId, data.deduplicationKey]
    );

    return rows[0];
}

async function createNotification(input) {
    const data = validateNotification(input);

    return transaction(async connection => {
        await lockVerifiedUser(
            connection,
            data.userId
        );

        return insertNotification(connection, data);
    });
}

async function listNotifications(userId, input = {}) {
    checkIds(userId);

    const { page, status } = validateFilters(input);

    return transaction(async connection => {
        await lockVerifiedUser(connection, userId);

        let condition = "";

        if (status === "unread") {
            condition = "AND read_at IS NULL";
        }

        if (status === "read") {
            condition = "AND read_at IS NOT NULL";
        }

        const offset = (page - 1) * PAGE_SIZE;

        const [rows] = await connection.execute(
            `SELECT ${notificationFields}
             FROM notifications
             WHERE user_id = ?
             ${condition}
             ORDER BY created_at DESC, id DESC
             LIMIT ? OFFSET ?`,
            [userId, PAGE_SIZE + 1, offset]
        );

        return {
            page,
            pageSize: PAGE_SIZE,
            hasMore: rows.length > PAGE_SIZE,
            notifications: rows.slice(0, PAGE_SIZE)
        };
    });
}

async function getUnreadCount(userId) {
    checkIds(userId);

    return transaction(async connection => {
        await lockVerifiedUser(connection, userId);

        const [[row]] = await connection.execute(
            `SELECT COUNT(*) AS total
             FROM notifications
             WHERE user_id = ?
             AND read_at IS NULL`,
            [userId]
        );

        return {
            unreadCount: Number(row.total)
        };
    });
}

async function markAsRead(userId, notificationId) {
    checkIds(userId, notificationId);

    return transaction(async connection => {
        await lockVerifiedUser(connection, userId);

        const [rows] = await connection.execute(
            `SELECT id
             FROM notifications
             WHERE id = ?
             AND user_id = ?
             FOR UPDATE`,
            [notificationId, userId]
        );

        if (!rows.length) {
            fail("NOTIFICATION_NOT_FOUND");
        }

        await connection.execute(
            `UPDATE notifications
             SET read_at = COALESCE(
                 read_at,
                 UTC_TIMESTAMP()
             )
             WHERE id = ?
             AND user_id = ?`,
            [notificationId, userId]
        );

        const [updated] = await connection.execute(
            `SELECT ${notificationFields}
             FROM notifications
             WHERE id = ?
             AND user_id = ?`,
            [notificationId, userId]
        );

        return updated[0];
    });
}

async function markAllAsRead(userId) {
    checkIds(userId);

    return transaction(async connection => {
        await lockVerifiedUser(connection, userId);

        const [result] = await connection.execute(
            `UPDATE notifications
             SET read_at = UTC_TIMESTAMP()
             WHERE user_id = ?
             AND read_at IS NULL`,
            [userId]
        );

        return {
            updatedCount: result.affectedRows
        };
    });
}

module.exports = {
    insertNotification,
    createNotification,
    listNotifications,
    getUnreadCount,
    markAsRead,
    markAllAsRead
};
