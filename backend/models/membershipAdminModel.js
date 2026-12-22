const {
    transaction,
    checkIds,
    fail
} = require("./storyBookmarkModel");

const {
    lockAdmin
} = require("./membershipPlanModel");

const {
    validateFilters,
    validateStatusAction
} = require(
    "../validators/membershipManagementValidator"
);

const PAGE_SIZE = 20;

const effectiveStatus = `
    CASE
        WHEN m.status = 'active'
         AND m.expires_at <= UTC_TIMESTAMP()
        THEN 'expired'
        ELSE m.status
    END
`;

const memberFields = `
    CAST(m.id AS CHAR) AS membershipId,
    CAST(m.user_id AS CHAR) AS userId,
    CAST(m.plan_id AS CHAR) AS planId,
    u.full_name AS fullName,
    u.email,
    m.register_number AS registerNumber,
    m.department,
    ${effectiveStatus} AS status,
    m.joined_at AS joinedAt,
    m.start_at AS startAt,
    m.expires_at AS expiresAt,
    m.created_at AS registeredAt,
    p.name AS planName,
    p.billing_period AS billingPeriod
`;

async function listMembers(adminId, input) {
    const filters = validateFilters(input);

    return transaction(async connection => {
        await lockAdmin(connection, adminId);

        const where = filters.status
            ? "WHERE (" + effectiveStatus + ") = ?"
            : "";

        const params = filters.status
            ? [filters.status]
            : [];

        const [rows] = await connection.execute(
            `SELECT ${memberFields}
             FROM memberships m
             JOIN users u ON u.id = m.user_id
             LEFT JOIN membership_plans p
               ON p.id = m.plan_id
             ${where}
             ORDER BY m.created_at DESC, m.id DESC
             LIMIT ? OFFSET ?`,
            [
                ...params,
                PAGE_SIZE + 1,
                (filters.page - 1) * PAGE_SIZE
            ]
        );

        return {
            page: filters.page,
            pageSize: PAGE_SIZE,
            hasMore: rows.length > PAGE_SIZE,
            members: rows.slice(0, PAGE_SIZE)
        };
    });
}

async function getMember(adminId, membershipId) {
    checkIds(membershipId);

    return transaction(async connection => {
        await lockAdmin(connection, adminId);

        const [rows] = await connection.execute(
            `SELECT ${memberFields}
             FROM memberships m
             JOIN users u ON u.id = m.user_id
             LEFT JOIN membership_plans p
               ON p.id = m.plan_id
             WHERE m.id = ?`,
            [membershipId]
        );

        if (!rows.length) {
            fail("MEMBERSHIP_NOT_FOUND");
        }

        return rows[0];
    });
}

async function changeStatus(
    adminId,
    membershipId,
    input
) {
    checkIds(membershipId);

    const action = validateStatusAction(input);

    return transaction(async connection => {
        await lockAdmin(connection, adminId);

        const [owners] = await connection.execute(
            `SELECT CAST(user_id AS CHAR) AS userId
             FROM memberships
             WHERE id = ?`,
            [membershipId]
        );

        if (!owners.length) {
            fail("MEMBERSHIP_NOT_FOUND");
        }

        await connection.execute(
            "SELECT id FROM users WHERE id = ? FOR UPDATE",
            [owners[0].userId]
        );

        const [rows] = await connection.execute(
            `SELECT
                status,
                expires_at <= UTC_TIMESTAMP()
                    AS hasExpired
             FROM memberships
             WHERE id = ?
             FOR UPDATE`,
            [membershipId]
        );

        if (!rows.length) {
            fail("MEMBERSHIP_NOT_FOUND");
        }

        const member = rows[0];

        let nextStatus;

        if (action === "suspend") {
            if (
                !["active", "expired"].includes(
                    member.status
                )
            ) {
                fail("MEMBERSHIP_INVALID_STATE");
            }

            const [pending] = await connection.execute(
                `SELECT id
                 FROM payment_transactions
                 WHERE membership_id = ?
                   AND status IN ('creating', 'created')
                 LIMIT 1
                 FOR UPDATE`,
                [membershipId]
            );

            if (pending.length) {
                fail("MEMBERSHIP_PAYMENT_PENDING");
            }

            nextStatus = "suspended";
        } else {
            if (member.status !== "suspended") {
                fail("MEMBERSHIP_INVALID_STATE");
            }

            nextStatus = Number(member.hasExpired)
                ? "expired"
                : "active";
        }

        await connection.execute(
            `UPDATE memberships
             SET status = ?
             WHERE id = ?`,
            [nextStatus, membershipId]
        );

        await connection.execute(
            `INSERT INTO membership_status_logs (
                membership_id,
                admin_user_id,
                previous_status,
                new_status,
                action
             ) VALUES (?, ?, ?, ?, ?)`,
            [
                membershipId,
                adminId,
                member.status,
                nextStatus,
                action
            ]
        );

        return {
            membershipId,
            status: nextStatus
        };
    });
}

module.exports = {
    listMembers,
    getMember,
    changeStatus
};
