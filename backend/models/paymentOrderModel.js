const {
    transaction,
    checkIds,
    fail
} = require("./storyBookmarkModel");

const {
    lockVerifiedUser
} = require("./membershipModel");

const {
    validateOrderRequest
} = require("../validators/paymentValidator");

const {
    validOrderId
} = require("../services/paymentGatewayService");

const paymentFields = `
    CAST(id AS CHAR) AS paymentId,
    CAST(membership_id AS CHAR) AS membershipId,
    CAST(plan_id AS CHAR) AS planId,
    request_key AS requestKey,
    purpose,
    gateway_mode AS gatewayMode,
    gateway_order_id AS orderId,
    amount_minor AS amountMinor,
    currency,
    billing_period AS billingPeriod,
    status
`;

async function lockMembership(connection, userId) {
    await lockVerifiedUser(connection, userId);

    const [rows] = await connection.execute(
        `SELECT
            CAST(id AS CHAR) AS id,
            status,
            expires_at AS expiresAt
         FROM memberships
         WHERE user_id = CAST(? AS UNSIGNED)
         FOR UPDATE`,
        [userId]
    );

    if (!rows.length) {
        fail("MEMBERSHIP_NOT_REGISTERED");
    }

    return rows[0];
}

async function reserveOrder(userId, input, mode) {
    checkIds(userId);

    const data = validateOrderRequest(input);

    if (mode !== "test") {
        fail("PAYMENT_MODE_NOT_ALLOWED");
    }

    return transaction(async connection => {
        const membership = await lockMembership(
            connection,
            userId
        );

        if (membership.status === "suspended") {
            fail("MEMBERSHIP_SUSPENDED");
        }

        const [existing] = await connection.execute(
            `SELECT ${paymentFields}
             FROM payment_transactions
             WHERE membership_id = CAST(? AS UNSIGNED)
               AND request_key = ?
             FOR UPDATE`,
            [
                membership.id,
                data.requestKey
            ]
        );

        if (existing.length) {
            const payment = existing[0];

            if (
                payment.planId !== data.planId ||
                payment.gatewayMode !== mode
            ) {
                fail("PAYMENT_REQUEST_CONFLICT");
            }

            return {
                ...payment,
                newlyReserved: false
            };
        }

        const [pending] = await connection.execute(
            `SELECT id
             FROM payment_transactions
             WHERE membership_id = CAST(? AS UNSIGNED)
               AND status IN ('creating', 'created')
             LIMIT 1
             FOR UPDATE`,
            [membership.id]
        );

        if (pending.length) {
            fail("PAYMENT_ALREADY_PENDING");
        }

        const [plans] = await connection.execute(
            `SELECT
                CAST(id AS CHAR) AS id,
                amount_minor AS amountMinor,
                currency,
                billing_period AS billingPeriod
             FROM membership_plans
             WHERE id = CAST(? AS UNSIGNED)
               AND is_active = TRUE
             FOR UPDATE`,
            [data.planId]
        );

        if (!plans.length) {
            fail("MEMBERSHIP_PLAN_UNAVAILABLE");
        }

        const plan = plans[0];
        const amount = Number(plan.amountMinor);

        if (
            !Number.isSafeInteger(amount) ||
            amount < 100 ||
            plan.currency !== "INR"
        ) {
            fail("PAYMENT_PLAN_AMOUNT_INVALID");
        }

        const purpose =
            membership.status === "pending"
                ? "activation"
                : "renewal";

        await connection.execute(
            `INSERT INTO payment_transactions (
                membership_id,
                plan_id,
                request_key,
                purpose,
                gateway,
                gateway_mode,
                amount_minor,
                currency,
                billing_period,
                status
             ) VALUES (
                ?, ?, ?, ?, 'razorpay',
                ?, ?, ?, ?, 'creating'
             )`,
            [
                membership.id,
                plan.id,
                data.requestKey,
                purpose,
                mode,
                amount,
                plan.currency,
                plan.billingPeriod
            ]
        );

        const [[row]] = await connection.query(
            "SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id"
        );

        return {
            paymentId: row.id,
            membershipId: membership.id,
            planId: plan.id,
            requestKey: data.requestKey,
            purpose,
            gatewayMode: mode,
            amountMinor: amount,
            currency: plan.currency,
            billingPeriod: plan.billingPeriod,
            status: "creating",
            orderId: null,
            newlyReserved: true
        };
    });
}

async function attachGatewayOrder(
    userId,
    paymentId,
    gatewayOrder
) {
    checkIds(userId, paymentId);

    if (
        !gatewayOrder ||
        !validOrderId(gatewayOrder.orderId)
    ) {
        fail("INVALID_PAYMENT_INPUT");
    }

    return transaction(async connection => {
        const membership = await lockMembership(
            connection,
            userId
        );

        const [rows] = await connection.execute(
            `SELECT ${paymentFields}
             FROM payment_transactions
             WHERE id = CAST(? AS UNSIGNED)
               AND membership_id = CAST(? AS UNSIGNED)
             FOR UPDATE`,
            [
                paymentId,
                membership.id
            ]
        );

        if (!rows.length) {
            fail("PAYMENT_NOT_FOUND");
        }

        const payment = rows[0];

        if (
            Number(payment.amountMinor) !==
                gatewayOrder.amountMinor ||
            payment.currency !== gatewayOrder.currency
        ) {
            fail("PAYMENT_DETAILS_MISMATCH");
        }

        if (
            payment.status === "created" &&
            payment.orderId === gatewayOrder.orderId
        ) {
            return payment;
        }

        if (payment.status !== "creating") {
            fail("PAYMENT_INVALID_STATE");
        }

        await connection.execute(
            `UPDATE payment_transactions
             SET gateway_order_id = ?,
                 status = 'created'
             WHERE id = CAST(? AS UNSIGNED)`,
            [
                gatewayOrder.orderId,
                paymentId
            ]
        );

        return {
            ...payment,
            orderId: gatewayOrder.orderId,
            status: "created"
        };
    });
}

module.exports = {
    lockMembership,
    reserveOrder,
    attachGatewayOrder
};
