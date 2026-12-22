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
