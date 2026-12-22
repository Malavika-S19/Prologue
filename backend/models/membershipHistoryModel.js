const {
    transaction,
    checkIds
} = require("./storyBookmarkModel");

const {
    lockVerifiedUser
} = require("./membershipModel");

const {
    lockAdmin
} = require("./membershipPlanModel");

const {
    validatePage
} = require(
    "../validators/membershipManagementValidator"
);

const PAGE_SIZE = 20;

async function authorize(
    connection,
    userId,
    admin
) {
    checkIds(userId);

    if (admin) {
        await lockAdmin(connection, userId);
    } else {
        await lockVerifiedUser(connection, userId);
    }
}

async function listPayments(
    userId,
    pageInput,
    admin = false
) {
    const page = validatePage(pageInput);

    return transaction(async connection => {
        await authorize(connection, userId, admin);

        const where = admin
            ? ""
            : "WHERE m.user_id = ?";

        const params = admin ? [] : [userId];

        const [rows] = await connection.execute(
            `SELECT
                CAST(p.id AS CHAR) AS paymentId,
                CAST(p.membership_id AS CHAR)
                    AS membershipId,
                CAST(p.plan_id AS CHAR) AS planId,
                p.purpose,
                p.gateway,
                p.gateway_mode AS gatewayMode,
                p.amount_minor AS amountMinor,
                p.currency,
                p.billing_period AS billingPeriod,
                p.status,
                p.created_at AS createdAt,
                p.verified_at AS verifiedAt,
                p.applied_at AS appliedAt
             FROM payment_transactions p
             JOIN memberships m
               ON m.id = p.membership_id
             ${where}
             ORDER BY p.created_at DESC, p.id DESC
             LIMIT ? OFFSET ?`,
            [
                ...params,
                PAGE_SIZE + 1,
                (page - 1) * PAGE_SIZE
            ]
        );

        return {
            page,
            pageSize: PAGE_SIZE,
            hasMore: rows.length > PAGE_SIZE,
            payments: rows.slice(0, PAGE_SIZE)
        };
    });
}

async function listRenewals(
    userId,
    pageInput,
    admin = false
) {
    const page = validatePage(pageInput);

    return transaction(async connection => {
        await authorize(connection, userId, admin);

        const where = admin
            ? ""
            : "WHERE m.user_id = ?";

        const params = admin ? [] : [userId];

        const [rows] = await connection.execute(
            `SELECT
                CAST(r.id AS CHAR) AS renewalId,
                CAST(r.membership_id AS CHAR)
                    AS membershipId,
                CAST(r.payment_id AS CHAR)
                    AS paymentId,
                r.previous_expires_at
                    AS previousExpiresAt,
                r.renewed_at AS renewedAt,
                r.new_expires_at AS newExpiresAt,
                p.amount_minor AS amountMinor,
                p.currency,
                p.billing_period AS billingPeriod,
                p.gateway_mode AS gatewayMode
             FROM membership_renewals r
             JOIN memberships m
               ON m.id = r.membership_id
             JOIN payment_transactions p
               ON p.id = r.payment_id
             ${where}
             ORDER BY r.renewed_at DESC, r.id DESC
             LIMIT ? OFFSET ?`,
            [
                ...params,
                PAGE_SIZE + 1,
                (page - 1) * PAGE_SIZE
            ]
        );

        return {
            page,
            pageSize: PAGE_SIZE,
            hasMore: rows.length > PAGE_SIZE,
            renewals: rows.slice(0, PAGE_SIZE)
        };
    });
}

module.exports = {
    listPayments,
    listRenewals
};
