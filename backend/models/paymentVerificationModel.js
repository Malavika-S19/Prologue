const {
    transaction,
    checkIds,
    fail
} = require("./storyBookmarkModel");

const {
    lockMembership
} = require("./paymentOrderModel");

const {
    validOrderId,
    validPaymentId
} = require("../services/paymentGatewayService");

async function lockPayment(
    connection,
    membershipId,
    transactionId
) {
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
            billing_period AS billingPeriod,
            purpose,
            status
         FROM payment_transactions
         WHERE id = CAST(? AS UNSIGNED)
           AND membership_id = CAST(? AS UNSIGNED)
         FOR UPDATE`,
        [transactionId, membershipId]
    );

    if (!rows.length) {
        fail("PAYMENT_NOT_FOUND");
    }

    return rows[0];
}

async function getVerificationTarget(
    userId,
    transactionId
) {
    checkIds(userId, transactionId);

    return transaction(async connection => {
        const membership = await lockMembership(
            connection,
            userId
        );

        const payment = await lockPayment(
            connection,
            membership.id,
            transactionId
        );

        if (
            !["created", "verified"].includes(
                payment.status
            ) ||
            !validOrderId(payment.orderId)
        ) {
            fail("PAYMENT_INVALID_STATE");
        }

        if (
            payment.gateway !== "razorpay" ||
            payment.gatewayMode !== "test"
        ) {
            fail("PAYMENT_MODE_NOT_ALLOWED");
        }

        return payment;
    });
}

async function membershipResult(
    connection,
    membershipId,
    transactionId,
    alreadyApplied
) {
    const [[row]] = await connection.execute(
        `SELECT
            CAST(id AS CHAR) AS membershipId,
            CAST(plan_id AS CHAR) AS planId,
            CASE
                WHEN status = 'active'
                 AND expires_at <= UTC_TIMESTAMP()
                THEN 'expired'
                ELSE status
            END AS status,
            joined_at AS joinedAt,
            start_at AS startAt,
            expires_at AS expiresAt
         FROM memberships
         WHERE id = CAST(? AS UNSIGNED)`,
        [membershipId]
    );

    return {
        transactionId,
        paymentStatus: "verified",
        alreadyApplied,
        membership: row
    };
}

async function applyVerifiedPayment(
    userId,
    transactionId,
    verified
) {
    checkIds(userId, transactionId);

    if (process.env.NODE_ENV === "production") {
        fail("PAYMENT_MODE_NOT_ALLOWED");
    }

    if (
        !verified ||
        verified.mode !== "test" ||
        !validOrderId(verified.orderId) ||
        !validPaymentId(verified.paymentId)
    ) {
        fail("INVALID_PAYMENT_INPUT");
    }

    return transaction(async connection => {
        const membership = await lockMembership(
            connection,
            userId
        );

        const payment = await lockPayment(
            connection,
            membership.id,
            transactionId
        );

        if (
            payment.gateway !== "razorpay" ||
            payment.gatewayMode !== verified.mode ||
            payment.orderId !== verified.orderId ||
            Number(payment.amountMinor) !==
                verified.amountMinor ||
            payment.currency !== verified.currency
        ) {
            fail("PAYMENT_DETAILS_MISMATCH");
        }

        if (payment.status === "verified") {
            if (
                payment.gatewayPaymentId !==
                verified.paymentId
            ) {
                fail("PAYMENT_DETAILS_MISMATCH");
            }

            return membershipResult(
                connection,
                membership.id,
                transactionId,
                true
            );
        }

        if (payment.status !== "created") {
            fail("PAYMENT_INVALID_STATE");
        }

        if (membership.status === "suspended") {
            fail("MEMBERSHIP_SUSPENDED");
        }

        const interval =
            payment.billingPeriod === "monthly"
                ? "1 MONTH"
                : payment.billingPeriod === "yearly"
                    ? "1 YEAR"
                    : null;

        if (!interval) {
            fail("PAYMENT_INVALID_STATE");
        }

        if (payment.purpose === "activation") {
            if (membership.status !== "pending") {
                fail("PAYMENT_INVALID_STATE");
            }

            await connection.execute(
                `UPDATE memberships
                 SET plan_id = CAST(? AS UNSIGNED),
                     status = 'active',
                     joined_at = UTC_TIMESTAMP(),
                     start_at = UTC_TIMESTAMP(),
                     expires_at = DATE_ADD(
                         UTC_TIMESTAMP(),
                         INTERVAL ${interval}
                     )
                 WHERE id = CAST(? AS UNSIGNED)`,
                [payment.planId, membership.id]
            );
        } else if (payment.purpose === "renewal") {
            if (
                !["active", "expired"].includes(
                    membership.status
                ) ||
                !membership.expiresAt
            ) {
                fail("PAYMENT_INVALID_STATE");
            }

            await connection.execute(
                `INSERT INTO membership_renewals (
                    membership_id,
                    payment_id,
                    previous_expires_at,
                    renewed_at,
                    new_expires_at
                 )
                 SELECT
                    id,
                    ?,
                    expires_at,
                    UTC_TIMESTAMP(),
                    DATE_ADD(
                        GREATEST(
                            expires_at,
                            UTC_TIMESTAMP()
                        ),
                        INTERVAL ${interval}
                    )
                 FROM memberships
                 WHERE id = CAST(? AS UNSIGNED)`,
                [transactionId, membership.id]
            );

            await connection.execute(
                `UPDATE memberships m
                 JOIN membership_renewals r
                   ON r.membership_id = m.id
                  AND r.payment_id = ?
                 SET m.plan_id = CAST(? AS UNSIGNED),
                     m.status = 'active',
                     m.start_at = GREATEST(
                         r.previous_expires_at,
                         r.renewed_at
                     ),
                     m.expires_at = r.new_expires_at
                 WHERE m.id = CAST(? AS UNSIGNED)`,
                [
                    transactionId,
                    payment.planId,
                    membership.id
                ]
            );
        } else {
            fail("PAYMENT_INVALID_STATE");
        }

        await connection.execute(
            `UPDATE payment_transactions
             SET gateway_payment_id = ?,
                 status = 'verified',
                 verified_at = UTC_TIMESTAMP(),
                 applied_at = UTC_TIMESTAMP()
             WHERE id = CAST(? AS UNSIGNED)`,
            [
                verified.paymentId,
                transactionId
            ]
        );

        return membershipResult(
            connection,
            membership.id,
            transactionId,
            false
        );
    });
}

module.exports = {
    getVerificationTarget,
    applyVerifiedPayment
};
