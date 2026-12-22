"use strict";

const {
    transaction,
    checkIds,
    fail
} = require("./storyBookmarkModel");

const {
    lockAdmin
} = require("./adminDashboardModel");

const {
    validateFilters,
    validateStatusAction
} = require("../validators/adminUserValidator");

const PAGE_SIZE = 20;

const userFields = `
    CAST(u.id AS CHAR) AS userId,
    u.full_name AS fullName,
    u.username,
    u.email,
    r.name AS role,
    u.status,
    u.email_verified_at AS emailVerifiedAt,
    u.onboarding_completed AS onboardingCompleted,
    u.created_at AS createdAt,
    u.last_login_at AS lastLoginAt
`;

async function listUsers(adminId, input = {}) {
    const filters = validateFilters(input);

    return transaction(async connection => {
        await lockAdmin(connection, adminId);

        const conditions = [];
        const values = [];

        if (filters.status !== "all") {
            conditions.push("u.status = ?");
            values.push(filters.status);
        }

        if (filters.role !== "all") {
            conditions.push("r.name = ?");
            values.push(filters.role);
        }

        if (filters.search) {
            conditions.push(`
                (
                    LOCATE(?, u.full_name) > 0
                    OR LOCATE(?, u.username) > 0
                    OR LOCATE(?, u.email) > 0
                )
            `);

            values.push(
                filters.search,
                filters.search,
                filters.search
            );
        }

        const where = conditions.length
            ? "WHERE " + conditions.join(" AND ")
            : "";

        const offset =
            (filters.page - 1) * PAGE_SIZE;

        const [rows] = await connection.execute(`
            SELECT ${userFields}
            FROM users u
            JOIN roles r ON r.id = u.role_id
            ${where}
            ORDER BY u.created_at DESC, u.id DESC
            LIMIT ? OFFSET ?
        `, [
            ...values,
            PAGE_SIZE + 1,
            offset
        ]);

        return {
            page: filters.page,
            pageSize: PAGE_SIZE,
            hasMore: rows.length > PAGE_SIZE,
            users: rows.slice(0, PAGE_SIZE)
        };
    });
}

async function getUser(adminId, userId) {
    checkIds(userId);

    return transaction(async connection => {
        await lockAdmin(connection, adminId);

        const [rows] = await connection.execute(`
            SELECT ${userFields}
            FROM users u
            JOIN roles r ON r.id = u.role_id
            WHERE u.id = CAST(? AS UNSIGNED)
        `, [userId]);

        if (!rows.length) {
            fail("ADMIN_USER_NOT_FOUND");
        }

        return rows[0];
    });
}

async function changeUserStatus(
    adminId,
    userId,
    input
) {
    checkIds(adminId, userId);

    const data = validateStatusAction(input);

    return transaction(async connection => {
        await lockAdmin(connection, adminId);

        if (adminId === userId) {
            fail("ADMIN_SELF_ACTION_FORBIDDEN");
        }

        const [rows] = await connection.execute(`
            SELECT
                CAST(u.id AS CHAR) AS id,
                u.status,
                r.name AS role
            FROM users u
            JOIN roles r ON r.id = u.role_id
            WHERE u.id = CAST(? AS UNSIGNED)
            FOR UPDATE
        `, [userId]);

        if (!rows.length) {
            fail("ADMIN_USER_NOT_FOUND");
        }

        const user = rows[0];

        if (!["user", "moderator"].includes(user.role)) {
            fail("ADMIN_TARGET_PROTECTED");
        }

        const expectedStatus =
            data.action === "suspend"
                ? "active"
                : "suspended";

        const newStatus =
            data.action === "suspend"
                ? "suspended"
                : "active";

        if (user.status !== expectedStatus) {
            fail("ADMIN_INVALID_STATUS_TRANSITION");
        }

        if (data.action === "suspend") {
            const [memberships] = await connection.execute(`
                SELECT CAST(id AS CHAR) AS id
                FROM memberships
                WHERE user_id = CAST(? AS UNSIGNED)
                FOR UPDATE
            `, [userId]);

            if (memberships.length) {
                const [pending] = await connection.execute(`
                    SELECT id
                    FROM payment_transactions
                    WHERE membership_id = CAST(? AS UNSIGNED)
                      AND status IN ('creating', 'created')
                    LIMIT 1
                    FOR UPDATE
                `, [memberships[0].id]);

                if (pending.length) {
                    fail("ADMIN_USER_PAYMENT_PENDING");
                }
            }
        }

        await connection.execute(`
            UPDATE users
            SET status = ?
            WHERE id = CAST(? AS UNSIGNED)
        `, [newStatus, userId]);

        const [sessions] = await connection.execute(`
            UPDATE user_sessions
            SET revoked_at = UTC_TIMESTAMP()
            WHERE user_id = CAST(? AS UNSIGNED)
              AND revoked_at IS NULL
        `, [userId]);

        await connection.execute(`
            INSERT INTO user_status_logs (
                user_id,
                admin_user_id,
                previous_status,
                new_status,
                action,
                reason,
                created_at
            )
            VALUES (?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())
        `, [
            userId,
            adminId,
            user.status,
            newStatus,
            data.action,
            data.reason
        ]);

        return {
            userId,
            previousStatus: user.status,
            status: newStatus,
            revokedSessions: sessions.affectedRows
        };
    });
}

module.exports = {
    listUsers,
    getUser,
    changeUserStatus
};
