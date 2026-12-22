const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

assert.equal(process.env.NODE_ENV, "test");
assert.equal(process.env.DB_NAME, "prologue_test_db");
assert.equal(process.env.DB_USER, "prologue_test_app");
assert.equal(process.env.DB_HOST, "localhost");

process.env.MEMBERSHIP_TERMS_VERSION = "test-v1";
process.env.ENABLE_MEMBERSHIP_PAYMENTS = "false";

const pool = require("../config/db");

const membership = require("../models/membershipModel");
const plans = require("../models/membershipPlanModel");
const orders = require("../models/paymentOrderModel");

const {
    createMembershipOrder
} = require("../services/paymentOrderService");

const suffix = crypto.randomBytes(6).toString("hex");

const userIds = [];
const planIds = [];

let safeDatabase = false;

let adminId;
let memberId;
let otherId;
let guestId;
let monthlyId;
let yearlyId;
let membershipId;
let reserved;

const requestKey = crypto.randomUUID();

const monthly = {
    name: "Test Monthly",
    billingPeriod: "monthly",
    amountMinor: 10000,
    benefits: "Temporary test benefits",
    isActive: true
};

const yearly = {
    ...monthly,
    name: "Test Yearly",
    billingPeriod: "yearly",
    amountMinor: 100000,
    isActive: false
};

function registration(label) {
    return {
        registerNumber: "TEST-" + label + "-" + suffix,
        department: "Computer Science",
        interests: ["reading"],
        acceptTerms: true,
        termsVersion: "test-v1"
    };
}

function orderRequest(planId = monthlyId) {
    return {
        planId,
        requestKey: crypto.randomUUID()
    };
}

async function createUser(label, role) {
    const connection = await pool.getConnection();

    try {
        const [result] = await connection.execute(
            `INSERT INTO users (
                role_id,
                full_name,
                username,
                email,
                password_hash,
                email_verified_at,
                status
             )
             SELECT id, ?, ?, ?, ?,
                    UTC_TIMESTAMP(), 'active'
             FROM roles
             WHERE name = ?`,
            [
                "Payment " + label,
                "pay_" + label + "_" + suffix,
                label + "_" + suffix + "@example.invalid",
                "unused-test-password-hash",
                role
            ]
        );

        assert.equal(result.affectedRows, 1);

        const [[row]] = await connection.query(
            "SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id"
        );

        userIds.push(row.id);

        return row.id;
    } finally {
        connection.release();
    }
}

before(async () => {
    const [[identity]] = await pool.query(
        `SELECT DATABASE() AS db,
                CURRENT_USER() AS account`
    );

    assert.equal(identity.db, "prologue_test_db");

    assert.equal(
        identity.account,
        "prologue_test_app@localhost"
    );

    safeDatabase = true;

    for (const table of [
        "membership_plans",
        "memberships",
        "payment_transactions",
        "membership_renewals"
    ]) {
        const [[row]] = await pool.query(
            "SELECT COUNT(*) AS total FROM " + table
        );

        assert.equal(Number(row.total), 0);
    }

    adminId = await createUser("admin", "admin");
    memberId = await createUser("member", "user");
    otherId = await createUser("other", "user");
    guestId = await createUser("guest", "user");

    const m = await plans.createPlan(adminId, monthly);

    monthlyId = m.planId;
    planIds.push(monthlyId);

    const y = await plans.createPlan(adminId, yearly);

    yearlyId = y.planId;
    planIds.push(yearlyId);

    const result = await membership.registerMembership(
        memberId,
        registration("member")
    );

    membershipId = result.membershipId;

    await membership.registerMembership(
        otherId,
        registration("other")
    );
});

after(async () => {
    try {
        if (safeDatabase) {
            for (const userId of userIds) {
                await pool.execute(
                    `DELETE r
                     FROM membership_renewals r
                     JOIN memberships m
                       ON m.id = r.membership_id
                     WHERE m.user_id = ?`,
                    [userId]
                );
                await pool.execute(
                    `DELETE pt
                     FROM payment_transactions pt
                     JOIN memberships m
                       ON m.id = pt.membership_id
                     WHERE m.user_id = ?`,
                    [userId]
                );

                await pool.execute(
                    "DELETE FROM memberships WHERE user_id = ?",
                    [userId]
                );

                await pool.execute(
                    "DELETE FROM user_preferences WHERE user_id = ?",
                    [userId]
                );

                await pool.execute(
                    "DELETE FROM users WHERE id = ?",
                    [userId]
                );
            }

            for (const planId of planIds) {
                await pool.execute(
                    "DELETE FROM membership_plans WHERE id = ?",
                    [planId]
                );
            }
        }
    } finally {
        await pool.end();
    }
});

test("Disabled payment service rejects checkout", async () => {
    await assert.rejects(
        createMembershipOrder(memberId, orderRequest()),
        { code: "MEMBERSHIP_PAYMENTS_DISABLED" }
    );
});

test("Unregistered user cannot reserve payment", async () => {
    await assert.rejects(
        orders.reserveOrder(
            guestId,
            orderRequest(),
            "test"
        ),
        { code: "MEMBERSHIP_NOT_REGISTERED" }
    );
});

test("Live payment mode is rejected", async () => {
    await assert.rejects(
        orders.reserveOrder(
            memberId,
            orderRequest(),
            "live"
        ),
        { code: "PAYMENT_MODE_NOT_ALLOWED" }
    );
});

test("Inactive plan cannot be purchased", async () => {
    await assert.rejects(
        orders.reserveOrder(
            memberId,
            orderRequest(yearlyId),
            "test"
        ),
        { code: "MEMBERSHIP_PLAN_UNAVAILABLE" }
    );
});

test("Member reserves activation order", async () => {
    reserved = await orders.reserveOrder(
        memberId,
        {
            planId: monthlyId,
            requestKey
        },
        "test"
    );

    assert.ok(reserved.paymentId);
    assert.equal(reserved.membershipId, membershipId);
    assert.equal(reserved.purpose, "activation");
    assert.equal(reserved.status, "creating");
    assert.equal(reserved.newlyReserved, true);
    assert.equal(reserved.orderId, null);
});

test("Order price comes from database", () => {
    assert.equal(Number(reserved.amountMinor), 10000);
    assert.equal(reserved.currency, "INR");
    assert.equal(reserved.billingPeriod, "monthly");
});

test("Same request key returns existing transaction", async () => {
    const result = await orders.reserveOrder(
        memberId,
        {
            planId: monthlyId,
            requestKey
        },
        "test"
    );

    assert.equal(result.paymentId, reserved.paymentId);
    assert.equal(result.newlyReserved, false);
});

test("Same request key cannot change plan", async () => {
    await assert.rejects(
        orders.reserveOrder(
            memberId,
            {
                planId: yearlyId,
                requestKey
            },
            "test"
        ),
        { code: "PAYMENT_REQUEST_CONFLICT" }
    );
});

test("Second unresolved order is rejected", async () => {
    await assert.rejects(
        orders.reserveOrder(
            memberId,
            orderRequest(),
            "test"
        ),
        { code: "PAYMENT_ALREADY_PENDING" }
    );
});

test("Price changes preserve existing order amount", async () => {
    await plans.updatePlan(adminId, monthlyId, {
        ...monthly,
        amountMinor: 15000
    });

    const result = await orders.reserveOrder(
        memberId,
        {
            planId: monthlyId,
            requestKey
        },
        "test"
    );

    assert.equal(Number(result.amountMinor), 10000);
});

test("Another member cannot attach gateway order", async () => {
    await assert.rejects(
        orders.attachGatewayOrder(
            otherId,
            reserved.paymentId,
            {
                orderId: "order_Test" + suffix,
                amountMinor: 10000,
                currency: "INR"
            }
        ),
        { code: "PAYMENT_NOT_FOUND" }
    );
});

test("Incorrect gateway amount is rejected", async () => {
    await assert.rejects(
        orders.attachGatewayOrder(
            memberId,
            reserved.paymentId,
            {
                orderId: "order_Test" + suffix,
                amountMinor: 1,
                currency: "INR"
            }
        ),
        { code: "PAYMENT_DETAILS_MISMATCH" }
    );
});

test("Incorrect gateway currency is rejected", async () => {
    await assert.rejects(
        orders.attachGatewayOrder(
            memberId,
            reserved.paymentId,
            {
                orderId: "order_Test" + suffix,
                amountMinor: 10000,
                currency: "USD"
            }
        ),
        { code: "PAYMENT_DETAILS_MISMATCH" }
    );
});

test("Valid gateway order is attached", async () => {
    const result = await orders.attachGatewayOrder(
        memberId,
        reserved.paymentId,
        {
            orderId: "order_Test" + suffix,
            amountMinor: 10000,
            currency: "INR"
        }
    );

    assert.equal(result.status, "created");

    assert.equal(
        result.orderId,
        "order_Test" + suffix
    );
});

test("Attaching same gateway order is idempotent", async () => {
    const result = await orders.attachGatewayOrder(
        memberId,
        reserved.paymentId,
        {
            orderId: "order_Test" + suffix,
            amountMinor: 10000,
            currency: "INR"
        }
    );

    assert.equal(result.status, "created");
});

test("Existing gateway order cannot be replaced", async () => {
    await assert.rejects(
        orders.attachGatewayOrder(
            memberId,
            reserved.paymentId,
            {
                orderId: "order_Other" + suffix,
                amountMinor: 10000,
                currency: "INR"
            }
        ),
        { code: "PAYMENT_INVALID_STATE" }
    );
});

test("Concurrent requests create only one reservation", async () => {
    const results = await Promise.allSettled([
        orders.reserveOrder(
            otherId,
            orderRequest(),
            "test"
        ),
        orders.reserveOrder(
            otherId,
            orderRequest(),
            "test"
        )
    ]);

    const success = results.filter(
        result => result.status === "fulfilled"
    );

    const failure = results.filter(
        result => result.status === "rejected"
    );

    assert.equal(success.length, 1);
    assert.equal(failure.length, 1);

    assert.equal(
        failure[0].reason.code,
        "PAYMENT_ALREADY_PENDING"
    );

    assert.equal(
        Number(success[0].value.amountMinor),
        15000
    );
});

test("Order creation does not activate membership", async () => {
    const result = await membership.getMembership(
        memberId
    );

    assert.equal(result.membership.status, "pending");
    assert.equal(result.membership.expiresAt, null);
});

test("Unverified order has no application timestamps", async () => {
    const [[row]] = await pool.execute(
        `SELECT
            gateway_payment_id,
            verified_at,
            applied_at
         FROM payment_transactions
         WHERE id = ?`,
        [reserved.paymentId]
    );

    assert.equal(row.gateway_payment_id, null);
    assert.equal(row.verified_at, null);
    assert.equal(row.applied_at, null);
});

test("Only two payment reservations exist", async () => {
    const [[row]] = await pool.query(
        "SELECT COUNT(*) AS total FROM payment_transactions"
    );

    assert.equal(Number(row.total), 2);
});


const verification = require(
    "../models/paymentVerificationModel"
);

const verifiedPayment = {
    orderId: "order_Test" + suffix,
    paymentId: "pay_Test" + suffix,
    amountMinor: 10000,
    currency: "INR",
    mode: "test"
};

let activation;
let renewal;
let renewalResult;
let yearlyRenewal;

function transactionId(payment) {
    const id = payment.transactionId || payment.paymentId;
    assert.ok(id);
    return id;
}

test("Verification target belongs to member", async () => {
    const result = await verification.getVerificationTarget(
        memberId,
        transactionId(reserved)
    );

    assert.equal(result.orderId, verifiedPayment.orderId);
    assert.equal(result.status, "created");
});

test("Other member cannot verify transaction", async () => {
    await assert.rejects(
        verification.getVerificationTarget(
            otherId,
            transactionId(reserved)
        ),
        { code: "PAYMENT_NOT_FOUND" }
    );
});

test("Incorrect verified amount cannot activate membership", async () => {
    await assert.rejects(
        verification.applyVerifiedPayment(
            memberId,
            transactionId(reserved),
            {
                ...verifiedPayment,
                amountMinor: 1
            }
        ),
        { code: "PAYMENT_DETAILS_MISMATCH" }
    );
});

test("Incorrect currency cannot activate membership", async () => {
    await assert.rejects(
        verification.applyVerifiedPayment(
            memberId,
            transactionId(reserved),
            {
                ...verifiedPayment,
                currency: "USD"
            }
        ),
        { code: "PAYMENT_DETAILS_MISMATCH" }
    );
});

test("Incorrect order cannot activate membership", async () => {
    await assert.rejects(
        verification.applyVerifiedPayment(
            memberId,
            transactionId(reserved),
            {
                ...verifiedPayment,
                orderId: "order_Wrong123"
            }
        ),
        { code: "PAYMENT_DETAILS_MISMATCH" }
    );
});

test("Rejected verification preserves pending membership", async () => {
    const [[row]] = await pool.execute(
        `SELECT status, expires_at
         FROM memberships
         WHERE id = ?`,
        [membershipId]
    );

    assert.equal(row.status, "pending");
    assert.equal(row.expires_at, null);
});

test("Concurrent activation applies exactly once", async () => {
    const results = await Promise.all([
        verification.applyVerifiedPayment(
            memberId,
            transactionId(reserved),
            verifiedPayment
        ),
        verification.applyVerifiedPayment(
            memberId,
            transactionId(reserved),
            verifiedPayment
        )
    ]);

    assert.equal(
        results.filter(r => !r.alreadyApplied).length,
        1
    );

    assert.equal(
        results.filter(r => r.alreadyApplied).length,
        1
    );

    activation = results.find(r => !r.alreadyApplied);

    assert.equal(activation.membership.status, "active");
    assert.equal(activation.paymentStatus, "verified");
});

test("Monthly activation expires after one calendar month", async () => {
    const [[row]] = await pool.execute(
        `SELECT
            expires_at = DATE_ADD(
                start_at,
                INTERVAL 1 MONTH
            ) AS correctExpiry,
            joined_at = start_at AS correctJoin
         FROM memberships
         WHERE id = ?`,
        [membershipId]
    );

    assert.equal(Number(row.correctExpiry), 1);
    assert.equal(Number(row.correctJoin), 1);
});

test("Verified payment records application timestamps", async () => {
    const [[row]] = await pool.execute(
        `SELECT status,
                gateway_payment_id,
                verified_at,
                applied_at
         FROM payment_transactions
         WHERE id = ?`,
        [transactionId(reserved)]
    );

    assert.equal(row.status, "verified");

    assert.equal(
        row.gateway_payment_id,
        verifiedPayment.paymentId
    );

    assert.ok(row.verified_at);
    assert.ok(row.applied_at);
});

test("Different gateway payment cannot replace verified payment", async () => {
    await assert.rejects(
        verification.applyVerifiedPayment(
            memberId,
            transactionId(reserved),
            {
                ...verifiedPayment,
                paymentId: "pay_Wrong123"
            }
        ),
        { code: "PAYMENT_DETAILS_MISMATCH" }
    );
});

test("Active membership can reserve renewal", async () => {
    renewal = await orders.reserveOrder(
        memberId,
        orderRequest(),
        "test"
    );

    assert.equal(renewal.purpose, "renewal");
    assert.equal(Number(renewal.amountMinor), 15000);

    await orders.attachGatewayOrder(
        memberId,
        transactionId(renewal),
        {
            orderId: "order_Renew" + suffix,
            amountMinor: 15000,
            currency: "INR"
        }
    );
});

const renewalPayment = {
    orderId: "order_Renew" + suffix,
    paymentId: "pay_Renew" + suffix,
    amountMinor: 15000,
    currency: "INR",
    mode: "test"
};

test("Duplicate gateway payment rolls back renewal", async () => {
    await assert.rejects(
        verification.applyVerifiedPayment(
            memberId,
            transactionId(renewal),
            {
                ...renewalPayment,
                paymentId: verifiedPayment.paymentId
            }
        ),
        { code: "ER_DUP_ENTRY" }
    );

    const [[row]] = await pool.execute(
        `SELECT COUNT(*) AS total
         FROM membership_renewals
         WHERE payment_id = ?`,
        [transactionId(renewal)]
    );

    assert.equal(Number(row.total), 0);

    const [[payment]] = await pool.execute(
        `SELECT status, applied_at
         FROM payment_transactions
         WHERE id = ?`,
        [transactionId(renewal)]
    );

    assert.equal(payment.status, "created");
    assert.equal(payment.applied_at, null);

    const [[member]] = await pool.execute(
        "SELECT expires_at FROM memberships WHERE id = ?",
        [membershipId]
    );

    assert.equal(
        new Date(member.expires_at).getTime(),
        new Date(activation.membership.expiresAt).getTime()
    );
});

test("Valid renewal extends active membership", async () => {
    renewalResult = await verification.applyVerifiedPayment(
        memberId,
        transactionId(renewal),
        renewalPayment
    );

    assert.equal(renewalResult.membership.status, "active");
    assert.equal(renewalResult.alreadyApplied, false);

    const [[row]] = await pool.execute(
        `SELECT
            new_expires_at = DATE_ADD(
                previous_expires_at,
                INTERVAL 1 MONTH
            ) AS correctExpiry
         FROM membership_renewals
         WHERE payment_id = ?`,
        [transactionId(renewal)]
    );

    assert.equal(Number(row.correctExpiry), 1);
});

test("Duplicate renewal does not extend membership twice", async () => {
    const result = await verification.applyVerifiedPayment(
        memberId,
        transactionId(renewal),
        renewalPayment
    );

    assert.equal(result.alreadyApplied, true);

    assert.deepEqual(
        result.membership.expiresAt,
        renewalResult.membership.expiresAt
    );

    const [[row]] = await pool.execute(
        `SELECT COUNT(*) AS total
         FROM membership_renewals
         WHERE payment_id = ?`,
        [transactionId(renewal)]
    );

    assert.equal(Number(row.total), 1);
});

test("Expired membership can reserve yearly renewal", async () => {
    await pool.execute(
        `UPDATE memberships
         SET status = 'expired',
             joined_at = UTC_TIMESTAMP() - INTERVAL 3 MONTH,
             start_at = UTC_TIMESTAMP() - INTERVAL 2 MONTH,
             expires_at = UTC_TIMESTAMP() - INTERVAL 1 MONTH
         WHERE id = ?`,
        [membershipId]
    );

    await plans.updatePlan(adminId, yearlyId, {
        ...yearly,
        isActive: true
    });

    yearlyRenewal = await orders.reserveOrder(
        memberId,
        orderRequest(yearlyId),
        "test"
    );

    assert.equal(yearlyRenewal.purpose, "renewal");

    await orders.attachGatewayOrder(
        memberId,
        transactionId(yearlyRenewal),
        {
            orderId: "order_Year" + suffix,
            amountMinor: 100000,
            currency: "INR"
        }
    );
});

test("Expired membership renews from current date for one year", async () => {
    const result = await verification.applyVerifiedPayment(
        memberId,
        transactionId(yearlyRenewal),
        {
            orderId: "order_Year" + suffix,
            paymentId: "pay_Year" + suffix,
            amountMinor: 100000,
            currency: "INR",
            mode: "test"
        }
    );

    assert.equal(result.membership.status, "active");
    assert.equal(result.membership.planId, yearlyId);

    const [[row]] = await pool.execute(
        `SELECT
            new_expires_at = DATE_ADD(
                renewed_at,
                INTERVAL 1 YEAR
            ) AS correctExpiry
         FROM membership_renewals
         WHERE payment_id = ?`,
        [transactionId(yearlyRenewal)]
    );

    assert.equal(Number(row.correctExpiry), 1);
});
