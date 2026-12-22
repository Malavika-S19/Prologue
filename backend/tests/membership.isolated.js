const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

assert.equal(process.env.NODE_ENV, "test");
assert.equal(process.env.DB_NAME, "prologue_test_db");
assert.equal(process.env.DB_USER, "prologue_test_app");
assert.equal(process.env.DB_HOST, "localhost");

process.env.ENABLE_ACCOUNT_CLEANUP = "false";
process.env.ENABLE_MEDIA_CLEANUP = "false";
process.env.ENABLE_NEWSPAPER_SCHEDULER = "false";
process.env.MEMBERSHIP_TERMS_VERSION = "test-v1";

const pool = require("../config/db");
const app = require("../server");

const membership = require(
    "../models/membershipModel"
);

const plans = require(
    "../models/membershipPlanModel"
);

const preferences = require(
    "../models/preferenceModel"
);

const {
    createSession
} = require("../models/sessionModel");

const {
    generateToken
} = require("../utils/tokenUtils");

const {
    COOKIE_NAME
} = require("../utils/cookieUtils");

const suffix = crypto.randomBytes(6).toString("hex");
const userIds = [];
const planIds = [];

let safeDatabase = false;
let server;
let baseUrl;

let adminId;
let memberId;
let otherId;
let unverifiedId;

let adminCookie;
let memberCookie;
let otherCookie;

let monthlyId;
let yearlyId;
let membershipId;

const passwordHash = "unused-test-password-hash";

const registration = {
    registerNumber: "TEST-" + suffix,
    department: "Computer Science",
    interests: ["reading", "poetry"],
    acceptTerms: true,
    termsVersion: "test-v1"
};

const monthly = {
    name: "Test Monthly",
    billingPeriod: "monthly",
    amountMinor: 10000,
    benefits: "Temporary test benefits",
    isActive: false
};

const yearly = {
    ...monthly,
    name: "Test Yearly",
    billingPeriod: "yearly",
    amountMinor: 100000
};

async function createUser(label, role, verified = true) {
    const connection = await pool.getConnection();

    try {
        await connection.execute(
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
                    IF(?, UTC_TIMESTAMP(), NULL),
                    'active'
             FROM roles
             WHERE name = ?`,
            [
                "Membership " + label,
                "mem_" + label + "_" + suffix,
                label + "_" + suffix + "@example.invalid",
                passwordHash,
                verified,
                role
            ]
        );

        const [[row]] = await connection.query(
            "SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id"
        );

        assert.notEqual(row.id, "0");

        userIds.push(row.id);

        return row.id;
    } finally {
        connection.release();
    }
}

async function createCookie(userId) {
    const [[user]] = await pool.execute(
        "SELECT email FROM users WHERE id = ?",
        [userId]
    );

    const sessionId = await createSession(
        userId,
        passwordHash,
        "Membership integration test",
        user.email
    );

    assert.ok(sessionId);

    return COOKIE_NAME + "=" +
        generateToken(userId, sessionId);
}

async function request(
    path,
    method = "GET",
    body,
    cookie
) {
    const headers = {
        Origin: process.env.FRONTEND_URL,
        "Content-Type": "application/json"
    };

    if (cookie) {
        headers.Cookie = cookie;
    }

    const response = await fetch(baseUrl + path, {
        method,
        headers,
        body: body === undefined
            ? undefined
            : JSON.stringify(body),
        redirect: "manual",
        signal: AbortSignal.timeout(10000)
    });

    return {
        status: response.status,
        body: await response.json()
    };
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

    const tables = [
        "membership_plans",
        "memberships",
        "payment_transactions",
        "membership_renewals"
    ];

    for (const table of tables) {
        const [[row]] = await pool.query(
            "SELECT COUNT(*) AS total FROM " + table
        );

        assert.equal(
            Number(row.total),
            0,
            "Test table must be empty: " + table
        );
    }

    adminId = await createUser("admin", "admin");
    memberId = await createUser("member", "user");
    otherId = await createUser("other", "user");

    unverifiedId = await createUser(
        "unverified",
        "user",
        false
    );

    adminCookie = await createCookie(adminId);
    memberCookie = await createCookie(memberId);
    otherCookie = await createCookie(otherId);

    await new Promise((resolve, reject) => {
        server = app.listen(
            0,
            "127.0.0.1",
            resolve
        );

        server.once("error", reject);
    });

    baseUrl = "http://127.0.0.1:" +
        server.address().port +
        "/api/membership";
});

after(async () => {
    try {
        if (server) {
            await new Promise((resolve, reject) => {
                server.close(error => {
                    if (error) reject(error);
                    else resolve();
                });

                server.closeAllConnections();
            });
        }

        if (safeDatabase) {
            for (const userId of userIds) {
                await pool.execute(
                    "DELETE FROM memberships WHERE user_id = ?",
                    [userId]
                );

                await pool.execute(
                    "DELETE FROM user_preferences WHERE user_id = ?",
                    [userId]
                );

                await pool.execute(
                    "DELETE FROM user_sessions WHERE user_id = ?",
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

test("Member cannot create membership plan", async () => {
    await assert.rejects(
        plans.createPlan(memberId, monthly),
        { code: "MEMBERSHIP_FORBIDDEN" }
    );
});

test("Admin creates monthly plan", async () => {
    const result = await plans.createPlan(
        adminId,
        monthly
    );

    monthlyId = result.planId;
    planIds.push(monthlyId);

    assert.ok(monthlyId);
});

test("Inactive plan is hidden publicly", async () => {
    const result = await plans.listPlans();

    assert.equal(
        result.some(p => p.id === monthlyId),
        false
    );
});

test("Admin can view inactive plan", async () => {
    const result = await plans.listPlans(adminId);

    assert.ok(
        result.some(p => p.id === monthlyId)
    );
});

test("Duplicate monthly plan is rejected", async () => {
    await assert.rejects(
        plans.createPlan(adminId, monthly),
        { code: "ER_DUP_ENTRY" }
    );
});

test("HTTP admin creates yearly plan", async () => {
    const result = await request(
        "/admin/plans",
        "POST",
        yearly,
        adminCookie
    );

    if (result.body.data?.planId) {
        yearlyId = result.body.data.planId;
        planIds.push(yearlyId);
    }

    assert.equal(result.status, 201);
    assert.ok(yearlyId);
});

test("Admin activates monthly plan", async () => {
    const result = await plans.updatePlan(
        adminId,
        monthlyId,
        {
            ...monthly,
            isActive: true
        }
    );

    assert.equal(result.updated, true);
});

test("Public sees active monthly plan", async () => {
    const result = await request("/plans");

    assert.equal(result.status, 200);

    assert.ok(
        result.body.data.some(
            p => p.id === monthlyId
        )
    );

    assert.equal(
        result.body.data.some(
            p => p.id === yearlyId
        ),
        false
    );
});

test("Plan billing period cannot be changed", async () => {
    await assert.rejects(
        plans.updatePlan(adminId, monthlyId, {
            ...monthly,
            billingPeriod: "yearly"
        }),
        { code: "MEMBERSHIP_PLAN_PERIOD_IMMUTABLE" }
    );
});

test("HTTP member cannot access admin plans", async () => {
    const result = await request(
        "/admin/plans",
        "GET",
        undefined,
        memberCookie
    );

    assert.equal(result.status, 403);
});

test("HTTP member cannot update plan", async () => {
    const result = await request(
        "/admin/plans/" + monthlyId,
        "PUT",
        monthly,
        memberCookie
    );

    assert.equal(result.status, 403);
});

test("Unverified user cannot register", async () => {
    await assert.rejects(
        membership.registerMembership(
            unverifiedId,
            registration
        ),
        { code: "MEMBERSHIP_FORBIDDEN" }
    );
});

test("Outdated terms are rejected", async () => {
    await assert.rejects(
        membership.registerMembership(memberId, {
            ...registration,
            termsVersion: "old-version"
        }),
        { code: "MEMBERSHIP_TERMS_OUTDATED" }
    );
});

test("User without membership receives null status", async () => {
    const result = await membership.getMembership(
        memberId
    );

    assert.equal(result.membership, null);
});

test("Existing interests can be saved before registration", async () => {
    const result = await preferences.savePreferences(
        memberId,
        ["creative_writing"]
    );

    assert.deepEqual(
        result.interests,
        ["creative_writing"]
    );
});

test("HTTP member registers successfully", async () => {
    const result = await request(
        "/register",
        "POST",
        registration,
        memberCookie
    );

    assert.equal(result.status, 201);

    membershipId = result.body.data.membershipId;

    assert.ok(membershipId);

    assert.equal(
        result.body.data.status,
        "pending"
    );

    assert.equal(
        result.body.data.paymentRequired,
        true
    );
});

test("Registration does not activate membership", async () => {
    const result = await membership.getMembership(
        memberId
    );

    assert.equal(result.membership.status, "pending");
    assert.equal(result.membership.joinedAt, null);
    assert.equal(result.membership.startAt, null);
    assert.equal(result.membership.expiresAt, null);
    assert.equal(result.membership.planId, null);
});

test("Registration saves shared reading interests", async () => {
    const result = await preferences.getPreferences(
        memberId
    );

    assert.deepEqual(
        result,
        ["reading", "poetry"]
    );
});

test("Duplicate account registration is rejected", async () => {
    await assert.rejects(
        membership.registerMembership(
            memberId,
            registration
        ),
        { code: "MEMBERSHIP_ALREADY_REGISTERED" }
    );
});

test("Duplicate register number is rejected", async () => {
    await assert.rejects(
        membership.registerMembership(
            otherId,
            registration
        ),
        { code: "ER_DUP_ENTRY" }
    );
});

test("Failed registration leaves no membership", async () => {
    const result = await membership.getMembership(
        otherId
    );

    assert.equal(result.membership, null);
});

test("HTTP member reads own membership", async () => {
    const result = await request(
        "/me",
        "GET",
        undefined,
        memberCookie
    );

    assert.equal(result.status, 200);

    assert.equal(
        result.body.data.membership.membershipId,
        membershipId
    );

    assert.equal(
        result.body.data.email,
        "member_" + suffix + "@example.invalid"
    );
});

test("HTTP other user sees only own membership", async () => {
    const result = await request(
        "/me",
        "GET",
        undefined,
        otherCookie
    );

    assert.equal(result.status, 200);

    assert.equal(
        result.body.data.membership,
        null
    );
});

test("HTTP registration rejects active status injection", async () => {
    const result = await request(
        "/register",
        "POST",
        {
            ...registration,
            status: "active"
        },
        otherCookie
    );

    assert.equal(result.status, 400);
});

test("HTTP admin updates plan price", async () => {
    const result = await request(
        "/admin/plans/" + monthlyId,
        "PUT",
        {
            ...monthly,
            amountMinor: 15000,
            isActive: true
        },
        adminCookie
    );

    assert.equal(result.status, 200);

    const publicPlans = await plans.listPlans();

    const plan = publicPlans.find(
        p => p.id === monthlyId
    );

    assert.equal(Number(plan.amountMinor), 15000);
});

test("Registration creates no payment records", async () => {
    const [[row]] = await pool.execute(
        `SELECT COUNT(*) AS total
         FROM payment_transactions
         WHERE membership_id = ?`,
        [membershipId]
    );

    assert.equal(Number(row.total), 0);
});
