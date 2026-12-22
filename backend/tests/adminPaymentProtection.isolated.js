"use strict";

const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const crypto = require("node:crypto");

assert.equal(process.env.NODE_ENV, "test");
assert.equal(process.env.DB_NAME, "prologue_test_db");
assert.equal(process.env.DB_USER, "prologue_test_app");

const pool = require("../config/db");

const {
    changeUserStatus
} = require("../models/adminUserModel");

const suffix = crypto.randomBytes(8).toString("hex");

let adminId;
let userId;
let membershipId;
let paymentId;
let planId;
let temporaryPlanId;
let safeDatabase = false;

const users = [];

async function createUser(role, label) {
    const username = "app_" + label + "_" + suffix;

    await pool.execute(`
        INSERT INTO users (
            role_id,
            full_name,
            username,
            email,
            password_hash,
            email_verified_at,
            status
        )
        VALUES (
            (SELECT id FROM roles WHERE name = ?),
            ?, ?, ?, ?,
            UTC_TIMESTAMP(),
            'active'
        )
    `, [
        role,
        "Payment Protection Test",
        username,
        username + "@example.invalid",
        "unused-test-password-hash"
    ]);

    const [[row]] = await pool.execute(`
        SELECT CAST(id AS CHAR) AS id
        FROM users
        WHERE username = ?
    `, [username]);

    users.push(row.id);

    return row.id;
}

async function getStatus() {
    const [[row]] = await pool.execute(`
        SELECT status FROM users
        WHERE id = CAST(? AS UNSIGNED)
    `, [userId]);

    return row.status;
}

async function getAuditCount() {
    const [[row]] = await pool.execute(`
        SELECT COUNT(*) AS total
        FROM user_status_logs
        WHERE user_id = CAST(? AS UNSIGNED)
    `, [userId]);

    return Number(row.total);
}

const suspension = {
    action: "suspend",
    reason: "Temporary integration test"
};

before(async () => {
    const [[identity]] = await pool.query(
        "SELECT DATABASE() AS db, CURRENT_USER() AS account"
    );

    assert.equal(identity.db, "prologue_test_db");
    assert.equal(
        identity.account,
        "prologue_test_app@localhost"
    );

    safeDatabase = true;

    adminId = await createUser("admin", "a");
    userId = await createUser("user", "u");

    let [plans] = await pool.query(`
        SELECT
            CAST(id AS CHAR) AS id,
            amount_minor AS amountMinor,
            billing_period AS billingPeriod
        FROM membership_plans
        LIMIT 1
    `);

    if (!plans.length) {
        const planName = "APP-Test-" + suffix;

        await pool.execute(`
            INSERT INTO membership_plans (
                name,
                billing_period,
                amount_minor,
                currency,
                benefits,
                is_active
            )
            VALUES (
                ?, 'monthly', 100,
                'INR', 'Temporary test plan', FALSE
            )
        `, [planName]);

        [plans] = await pool.execute(`
            SELECT
                CAST(id AS CHAR) AS id,
                amount_minor AS amountMinor,
                billing_period AS billingPeriod
            FROM membership_plans
            WHERE name = ?
        `, [planName]);

        temporaryPlanId = plans[0].id;
    }

    assert.ok(plans.length);

    const plan = plans[0];
    planId = plan.id;

    await pool.execute(`
        INSERT INTO memberships (
            user_id,
            register_number,
            department,
            terms_version,
            terms_accepted_at,
            status
        )
        VALUES (
            ?, ?, 'CSE', 'test-v1',
            UTC_TIMESTAMP(), 'pending'
        )
    `, [
        userId,
        "APP-" + suffix
    ]);

    const [[membership]] = await pool.execute(`
        SELECT CAST(id AS CHAR) AS id
        FROM memberships
        WHERE user_id = CAST(? AS UNSIGNED)
    `, [userId]);

    membershipId = membership.id;

    const requestKey = crypto.randomUUID();

    await pool.execute(`
        INSERT INTO payment_transactions (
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
        )
        VALUES (
            ?, ?, ?, 'activation',
            'razorpay', 'test',
            ?, 'INR', ?, 'creating'
        )
    `, [
        membershipId,
        planId,
        requestKey,
        plan.amountMinor,
        plan.billingPeriod
    ]);

    const [[payment]] = await pool.execute(`
        SELECT CAST(id AS CHAR) AS id
        FROM payment_transactions
        WHERE membership_id = ?
          AND request_key = ?
    `, [membershipId, requestKey]);

    paymentId = payment.id;
});

test("Creating payment prevents account suspension", async () => {
    await assert.rejects(
        () => changeUserStatus(
            adminId, userId, suspension
        ),
        { code: "ADMIN_USER_PAYMENT_PENDING" }
    );
});

test("Rejected suspension preserves active account", async () => {
    assert.equal(await getStatus(), "active");
});

test("Rejected suspension creates no audit record", async () => {
    assert.equal(await getAuditCount(), 0);
});

test("Created payment also prevents suspension", async () => {
    await pool.execute(`
        UPDATE payment_transactions
        SET status = 'created',
            gateway_order_id = ?
        WHERE id = CAST(? AS UNSIGNED)
    `, ["order_" + suffix, paymentId]);

    await assert.rejects(
        () => changeUserStatus(
            adminId, userId, suspension
        ),
        { code: "ADMIN_USER_PAYMENT_PENDING" }
    );

    assert.equal(await getStatus(), "active");
    assert.equal(await getAuditCount(), 0);
});

test("Resolved failed payment permits suspension", async () => {
    // Simulate a reconciled failed payment.
    // No actual gateway operation is performed.

    await pool.execute(`
        UPDATE payment_transactions
        SET status = 'failed'
        WHERE id = CAST(? AS UNSIGNED)
    `, [paymentId]);

    const result = await changeUserStatus(
        adminId, userId, suspension
    );

    assert.equal(result.status, "suspended");
    assert.equal(await getStatus(), "suspended");
});

test("Successful suspension creates audit record", async () => {
    assert.equal(await getAuditCount(), 1);
});

test("Administrator can restore account", async () => {
    const result = await changeUserStatus(
        adminId,
        userId,
        {
            action: "restore",
            reason: "Integration test restoration"
        }
    );

    assert.equal(result.status, "active");
    assert.equal(await getStatus(), "active");
    assert.equal(await getAuditCount(), 2);
});


test("Pending payment blocks self-deactivation", async () => {
    const account = require("../models/accountModel");

    await pool.execute(`
        UPDATE payment_transactions
        SET status = 'created'
        WHERE id = CAST(? AS UNSIGNED)
    `, [paymentId]);

    const result = await account.deactivateAccount(
        userId,
        "unused-test-password-hash"
    );

    assert.equal(result, false);
    assert.equal(await getStatus(), "active");
});

test("Pending payment blocks deletion request", async () => {
    const deletion = require("../models/accountDeletionModel");

    const [[user]] = await pool.execute(`
        SELECT email FROM users
        WHERE id = CAST(? AS UNSIGNED)
    `, [userId]);

    const result = await deletion.createDeletionRequest(
        userId,
        "unused-test-password-hash",
        user.email
    );

    assert.equal(result.status, "payment_pending");
    assert.equal(await getStatus(), "active");
});

test("Payment started after OTP blocks deletion", async () => {
    const deletion = require("../models/accountDeletionModel");

    await pool.execute(`
        UPDATE payment_transactions
        SET status = 'failed'
        WHERE id = CAST(? AS UNSIGNED)
    `, [paymentId]);

    const [[user]] = await pool.execute(`
        SELECT email FROM users
        WHERE id = CAST(? AS UNSIGNED)
    `, [userId]);

    const request = await deletion.createDeletionRequest(
        userId,
        "unused-test-password-hash",
        user.email
    );

    assert.equal(request.status, "success");

    await pool.execute(`
        UPDATE payment_transactions
        SET status = 'created'
        WHERE id = CAST(? AS UNSIGNED)
    `, [paymentId]);

    const result = await deletion.verifyDeletionRequest(
        userId,
        "unused-test-password-hash",
        user.email,
        request.otp
    );

    assert.equal(result.status, "payment_pending");
    assert.equal(await getStatus(), "active");
});

test("Resolved payment permits self-deactivation", async () => {
    const account = require("../models/accountModel");

    await pool.execute(`
        UPDATE payment_transactions
        SET status = 'failed'
        WHERE id = CAST(? AS UNSIGNED)
    `, [paymentId]);

    const result = await account.deactivateAccount(
        userId,
        "unused-test-password-hash"
    );

    assert.equal(result, true);
    assert.equal(await getStatus(), "deactivated");
});

after(async () => {
    try {
        if (!safeDatabase) return;

        if (membershipId) {
            await pool.execute(`
                DELETE FROM payment_transactions
                WHERE membership_id = CAST(? AS UNSIGNED)
            `, [membershipId]);

            await pool.execute(`
                DELETE FROM memberships
                WHERE id = CAST(? AS UNSIGNED)
            `, [membershipId]);
        }

        if (temporaryPlanId) {
            await pool.execute(`
                DELETE FROM membership_plans
                WHERE id = CAST(? AS UNSIGNED)
            `, [temporaryPlanId]);
        }

        if (userId) {
            await pool.execute(`
                DELETE FROM user_status_logs
                WHERE user_id = CAST(? AS UNSIGNED)
            `, [userId]);
        }

        for (const id of users.reverse()) {
            await pool.execute(`
                DELETE FROM user_sessions
                WHERE user_id = CAST(? AS UNSIGNED)
            `, [id]);

            await pool.execute(`
                DELETE FROM users
                WHERE id = CAST(? AS UNSIGNED)
            `, [id]);
        }

        console.log("Payment protection fixtures removed.");
    } finally {
        await pool.end();
    }
});
