const {
    transaction,
    checkIds,
    fail
} = require("./storyBookmarkModel");

const {
    lockMembership
} = require("./paymentOrderModel");

async function getRecoveryTarget(userId, transactionId) {
    checkIds(userId, transactionId);

    return transaction(async connection => {
        const membership = await lockMembership(
            connection,
            userId
        );

        const [rows] = await connection.execute(
            `SELECT
                CAST(id AS CHAR) AS transactionId,
                CAST(plan_id AS CHAR) AS planId,
                gateway,
                gateway_mode AS gatewayMode,
                gateway_order_id AS orderId,
                gateway_payment_id AS gatewayPaymentId,
                amount_minor AS amountMinor,
                currency,
                purpose,
                status
             FROM payment_transactions
             WHERE id = CAST(? AS UNSIGNED)
               AND membership_id = CAST(? AS UNSIGNED)
             FOR UPDATE`,
            [transactionId, membership.id]
        );

        if (!rows.length) {
            fail("PAYMENT_NOT_FOUND");
        }

        const payment = rows[0];

        if (
            payment.gateway !== "razorpay" ||
            payment.gatewayMode !== "test"
        ) {
            fail("PAYMENT_MODE_NOT_ALLOWED");
        }

        if (![
            "creating",
            "created",
            "verified"
        ].includes(payment.status)) {
            fail("PAYMENT_INVALID_STATE");
        }

        if (
            membership.status === "suspended" &&
            payment.status !== "verified"
        ) {
            fail("MEMBERSHIP_SUSPENDED");
        }

        return payment;
    });
}

module.exports = {
    getRecoveryTarget
};
