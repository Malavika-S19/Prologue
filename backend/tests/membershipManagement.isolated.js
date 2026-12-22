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
const members = require("../models/membershipModel");
const plans = require("../models/membershipPlanModel");
const orders = require("../models/paymentOrderModel");
const history = require("../models/membershipHistoryModel");
const admin = require("../models/membershipAdminModel");

const {
    applyVerifiedPayment
} = require("../models/paymentVerificationModel");

const suffix = crypto.randomBytes(6).toString("hex");

const userIds = [];
const planIds = [];

let safeDatabase = false;
let adminId;
let memberId;
let otherId;
let membershipId;
let otherMembershipId;
let planId;
let payment;
let renewal;
let originalExpiry;

async function createUser(label, role) {
    const connection = await pool.getConnection();

    try {
        const [result] = await connection.execute(
            `INSERT INTO users (
                role_id, full_name, username,
                email, password_hash,
                email_verified_at, status
             )
             SELECT id, ?, ?, ?, ?,
                    UTC_TIMESTAMP(), 'active'
             FROM roles
             WHERE name = ?`,
            [
                "Management " + label,
                "mgmt_" + label + "_" + suffix,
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

async function register(userId, label) {
    return members.registerMembership(userId, {
        registerNumber: "TEST-" + label + "-" + suffix,
        department: "Computer Science",
        interests: ["reading"],
        acceptTerms: true,
        termsVersion: "test-v1"
    });
}

async function preparePayment(userId, label) {
    const reserved = await orders.reserveOrder(
        userId,
        {
            planId,
            requestKey: crypto.randomUUID()
        },
        "test"
    );

    return orders.attachGatewayOrder(
        userId,
        reserved.paymentId,
        {
            orderId: "order_" + label + suffix,
            amountMinor: Number(reserved.amountMinor),
            currency: reserved.currency
        }
    );
}

async function applyPayment(userId, record, label) {
    return applyVerifiedPayment(
        userId,
        record.paymentId,
        {
            orderId: record.orderId,
            paymentId: "pay_" + label + suffix,
            amountMinor: Number(record.amountMinor),
            currency: record.currency,
            mode: "test"
        }
    );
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

    const plan = await plans.createPlan(adminId, {
        name: "Management Test Monthly",
        billingPeriod: "monthly",
        amountMinor: 10000,
        benefits: "Temporary test benefits",
        isActive: true
    });

    planId = plan.planId;
    planIds.push(planId);

    membershipId = (
        await register(memberId, "member")
    ).membershipId;

    otherMembershipId = (
        await register(otherId, "other")
    ).membershipId;

    payment = await preparePayment(
        memberId, "Activation"
    );

    await applyPayment(
        memberId, payment, "Activation"
    );

    renewal = await preparePayment(
        memberId, "Renewal"
    );

    await applyPayment(
        memberId, renewal, "Renewal"
    );

    const result = await members.getMembership(memberId);

    originalExpiry = result.membership.expiresAt;
});

after(async () => {
    try {
        if (safeDatabase) {
            for (const userId of userIds) {
                await pool.execute(
                    `DELETE l
                     FROM membership_status_logs l
                     JOIN memberships m
                       ON m.id = l.membership_id
                     WHERE m.user_id = ?`,
                    [userId]
                );

                await pool.execute(
                    `DELETE r
                     FROM membership_renewals r
                     JOIN memberships m
                       ON m.id = r.membership_id
                     WHERE m.user_id = ?`,
                    [userId]
                );

                await pool.execute(
                    `DELETE p
                     FROM payment_transactions p
                     JOIN memberships m
                       ON m.id = p.membership_id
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

            for (const id of planIds) {
                await pool.execute(
                    "DELETE FROM membership_plans WHERE id = ?",
                    [id]
                );
            }
        }
    } finally {
        await pool.end();
    }
});

test("Member sees own payment history", async () => {
    const result = await history.listPayments(memberId);

    assert.equal(result.payments.length, 2);

    assert.ok(result.payments.every(
        row => row.membershipId === membershipId
    ));
});

test("Other member cannot see those payments", async () => {
    const result = await history.listPayments(otherId);

    assert.equal(result.payments.length, 0);
});

test("Payment history excludes sensitive fields", async () => {
    const result = await history.listPayments(memberId);

    for (const row of result.payments) {
        for (const field of [
            "requestKey",
            "signature",
            "keySecret",
            "gatewayPaymentId",
            "orderId"
        ]) {
            assert.equal(
                Object.hasOwn(row, field),
                false
            );
        }
    }
});

test("Member sees own renewal history", async () => {
    const result = await history.listRenewals(memberId);

    assert.equal(result.renewals.length, 1);

    assert.equal(
        result.renewals[0].paymentId,
        renewal.paymentId
    );
});

test("Other member cannot see renewal history", async () => {
    const result = await history.listRenewals(otherId);

    assert.equal(result.renewals.length, 0);
});

test("Payment history pagination works", async () => {
    const result = await history.listPayments(
        memberId, "2"
    );

    assert.equal(result.page, 2);
    assert.equal(result.pageSize, 20);
    assert.equal(result.payments.length, 0);
    assert.equal(result.hasMore, false);
});

test("Admin can view all payments", async () => {
    const result = await history.listPayments(
        adminId, "1", true
    );

    assert.equal(result.payments.length, 2);
});

test("Admin can view all renewals", async () => {
    const result = await history.listRenewals(
        adminId, "1", true
    );

    assert.equal(result.renewals.length, 1);
});

test("Normal member cannot access admin payments", async () => {
    await assert.rejects(
        history.listPayments(memberId, "1", true),
        { code: "MEMBERSHIP_FORBIDDEN" }
    );
});

test("Normal member cannot access admin renewals", async () => {
    await assert.rejects(
        history.listRenewals(memberId, "1", true),
        { code: "MEMBERSHIP_FORBIDDEN" }
    );
});

test("Admin can list memberships", async () => {
    const result = await admin.listMembers(adminId, {});

    assert.equal(result.members.length, 2);
});

test("Admin can filter active memberships", async () => {
    const result = await admin.listMembers(
        adminId, { status: "active" }
    );

    assert.equal(result.members.length, 1);
    assert.equal(
        result.members[0].membershipId,
        membershipId
    );
});

test("Admin can filter pending memberships", async () => {
    const result = await admin.listMembers(
        adminId, { status: "pending" }
    );

    assert.equal(result.members.length, 1);
    assert.equal(
        result.members[0].membershipId,
        otherMembershipId
    );
});

test("Admin can retrieve membership details", async () => {
    const result = await admin.getMember(
        adminId, membershipId
    );

    assert.equal(result.status, "active");
    assert.equal(result.userId, memberId);
});

test("Normal member cannot list all members", async () => {
    await assert.rejects(
        admin.listMembers(memberId, {}),
        { code: "MEMBERSHIP_FORBIDDEN" }
    );
});

test("Normal member cannot access admin details", async () => {
    await assert.rejects(
        admin.getMember(memberId, otherMembershipId),
        { code: "MEMBERSHIP_FORBIDDEN" }
    );
});

test("Normal member cannot suspend membership", async () => {
    await assert.rejects(
        admin.changeStatus(
            memberId,
            membershipId,
            { action: "suspend" }
        ),
        { code: "MEMBERSHIP_FORBIDDEN" }
    );
});

test("Admin cannot manually activate unpaid member", async () => {
    await assert.rejects(
        admin.changeStatus(
            adminId,
            otherMembershipId,
            { action: "restore" }
        ),
        { code: "MEMBERSHIP_INVALID_STATE" }
    );
});

test("Admin cannot suspend pending membership", async () => {
    await assert.rejects(
        admin.changeStatus(
            adminId,
            otherMembershipId,
            { action: "suspend" }
        ),
        { code: "MEMBERSHIP_INVALID_STATE" }
    );
});

test("Admin can suspend active membership", async () => {
    const result = await admin.changeStatus(
        adminId,
        membershipId,
        { action: "suspend" }
    );

    assert.equal(result.status, "suspended");
});

test("Suspended member cannot purchase renewal", async () => {
    await assert.rejects(
        orders.reserveOrder(
            memberId,
            {
                planId,
                requestKey: crypto.randomUUID()
            },
            "test"
        ),
        { code: "MEMBERSHIP_SUSPENDED" }
    );
});

test("Admin can restore suspended membership", async () => {
    const result = await admin.changeStatus(
        adminId,
        membershipId,
        { action: "restore" }
    );

    assert.equal(result.status, "active");
});

test("Restoration preserves original expiry", async () => {
    const result = await members.getMembership(memberId);

    assert.deepEqual(
        result.membership.expiresAt,
        originalExpiry
    );
});

test("Expired suspended membership restores as expired", async () => {
    await admin.changeStatus(
        adminId,
        membershipId,
        { action: "suspend" }
    );

    await pool.execute(
        `UPDATE memberships
         SET joined_at = DATE_SUB(
                 UTC_TIMESTAMP(), INTERVAL 3 MONTH
             ),
             start_at = DATE_SUB(
                 UTC_TIMESTAMP(), INTERVAL 2 MONTH
             ),
             expires_at = DATE_SUB(
                 UTC_TIMESTAMP(), INTERVAL 1 DAY
             )
         WHERE id = ?`,
        [membershipId]
    );

    const result = await admin.changeStatus(
        adminId,
        membershipId,
        { action: "restore" }
    );

    assert.equal(result.status, "expired");
});

test("Admin expiry filter works", async () => {
    const result = await admin.listMembers(
        adminId, { status: "expired" }
    );

    assert.equal(result.members.length, 1);

    assert.equal(
        result.members[0].membershipId,
        membershipId
    );
});

test("Unresolved payment prevents suspension", async () => {
    await preparePayment(memberId, "Pending");

    await assert.rejects(
        admin.changeStatus(
            adminId,
            membershipId,
            { action: "suspend" }
        ),
        { code: "MEMBERSHIP_PAYMENT_PENDING" }
    );
});

test("HTTP management security", async t => {
    const app = require("../server");

    const {
        createSession
    } = require("../models/sessionModel");

    const {
        generateToken
    } = require("../utils/tokenUtils");

    const {
        COOKIE_NAME
    } = require("../utils/cookieUtils");

    const server = app.listen(0, "127.0.0.1");

    try {
        await new Promise((resolve, reject) => {
            if (server.listening) {
                resolve();
            } else {
                server.once("listening", resolve);
                server.once("error", reject);
            }
        });

        const base =
            "http://127.0.0.1:" +
            server.address().port +
            "/api/membership";

        async function cookie(userId) {
            const [[user]] = await pool.execute(
                "SELECT email FROM users WHERE id = ?",
                [userId]
            );

            const sid = await createSession(
                userId,
                "unused-test-password-hash",
                "Membership HTTP integration test",
                user.email
            );

            assert.ok(sid);

            return COOKIE_NAME + "=" +
                generateToken(userId, sid);
        }

        const memberCookie = await cookie(memberId);
        const otherCookie = await cookie(otherId);
        const adminCookie = await cookie(adminId);

        async function request(
            path,
            session,
            method = "GET",
            body,
            origin = process.env.FRONTEND_URL
        ) {
            const headers = {
                Origin: origin
            };

            if (session) {
                headers.Cookie = session;
            }

            if (body !== undefined) {
                headers["Content-Type"] =
                    "application/json";
            }

            const response = await fetch(
                base + path,
                {
                    method,
                    headers,
                    body: body === undefined
                        ? undefined
                        : JSON.stringify(body),
                    redirect: "manual",
                    signal: AbortSignal.timeout(10000)
                }
            );

            return {
                status: response.status,
                data: await response.json(),
                cacheControl:
                    response.headers.get("cache-control")
            };
        }

        for (const path of [
            "/me/payments",
            "/me/renewals",
            "/admin/members",
            "/admin/payments",
            "/admin/renewals"
        ]) {
            await t.test(
                "Guest denied " + path,
                async () => {
                    const result = await request(path);
                    assert.equal(result.status, 401);
                }
            );
        }

        for (const path of [
            "/admin/members",
            "/admin/members/" + membershipId,
            "/admin/payments",
            "/admin/renewals"
        ]) {
            await t.test(
                "Member denied " + path,
                async () => {
                    const result = await request(
                        path,
                        memberCookie
                    );

                    assert.equal(result.status, 403);
                }
            );
        }

        await t.test("Own payment history", async () => {
            const result = await request(
                "/me/payments",
                memberCookie
            );

            assert.equal(result.status, 200);
            assert.equal(
                result.data.data.payments.length,
                3
            );

            assert.ok(
                result.cacheControl.includes("no-store")
            );
        });

        await t.test("Other payment history is private", async () => {
            const result = await request(
                "/me/payments",
                otherCookie
            );

            assert.equal(result.status, 200);
            assert.equal(
                result.data.data.payments.length,
                0
            );
        });

        await t.test("Own renewal history", async () => {
            const result = await request(
                "/me/renewals",
                memberCookie
            );

            assert.equal(result.status, 200);
            assert.equal(
                result.data.data.renewals.length,
                1
            );
        });

        for (const path of [
            "/admin/members",
            "/admin/members/" + membershipId,
            "/admin/payments",
            "/admin/renewals"
        ]) {
            await t.test(
                "Admin allowed " + path,
                async () => {
                    const result = await request(
                        path,
                        adminCookie
                    );

                    assert.equal(result.status, 200);
                }
            );
        }

        await t.test("Invalid page rejected", async () => {
            const result = await request(
                "/me/payments?page=0",
                memberCookie
            );

            assert.equal(result.status, 400);
        });

        await t.test("Invalid status filter rejected", async () => {
            const result = await request(
                "/admin/members?status=verified",
                adminCookie
            );

            assert.equal(result.status, 400);
        });

        await t.test("Member cannot change status", async () => {
            const result = await request(
                "/admin/members/" + membershipId + "/status",
                memberCookie,
                "PATCH",
                { action: "suspend" }
            );

            assert.equal(result.status, 403);
        });

        await t.test("Cross-origin status change rejected", async () => {
            const result = await request(
                "/admin/members/" + membershipId + "/status",
                adminCookie,
                "PATCH",
                { action: "suspend" },
                "https://untrusted.example"
            );

            assert.equal(result.status, 403);
        });

        await t.test("Manual activation rejected", async () => {
            const result = await request(
                "/admin/members/" +
                    otherMembershipId + "/status",
                adminCookie,
                "PATCH",
                { action: "activate" }
            );

            assert.equal(result.status, 400);
        });

        await t.test("Pending payment prevents suspension", async () => {
            const result = await request(
                "/admin/members/" + membershipId + "/status",
                adminCookie,
                "PATCH",
                { action: "suspend" }
            );

            assert.equal(result.status, 409);
        });

        await t.test("Guest cannot create payment order", async () => {
            const result = await request(
                "/payments/orders",
                null,
                "POST",
                {
                    planId,
                    requestKey: crypto.randomUUID()
                }
            );

            assert.equal(result.status, 401);
        });

        await t.test("Disabled payment order rejected", async () => {
            const result = await request(
                "/payments/orders",
                memberCookie,
                "POST",
                {
                    planId,
                    requestKey: crypto.randomUUID()
                }
            );

            assert.equal(result.status, 503);
        });

        await t.test("Guest cannot verify payment", async () => {
            const result = await request(
                "/payments/verify",
                null,
                "POST",
                {}
            );

            assert.equal(result.status, 401);
        });

        await t.test("Disabled verification rejected", async () => {
            const result = await request(
                "/payments/verify",
                memberCookie,
                "POST",
                {
                    transactionId: payment.paymentId,
                    gatewayPaymentId: "pay_Test123",
                    signature: "a".repeat(64)
                }
            );

            assert.equal(result.status, 503);
        });

    } finally {
        await new Promise(resolve => {
            server.close(resolve);
            server.closeAllConnections();
        });

        for (const userId of userIds) {
            await pool.execute(
                "DELETE FROM user_sessions WHERE user_id = ?",
                [userId]
            );
        }
    }
});

test("Successful status changes are audited", async () => {
    const [rows] = await pool.execute(
        `SELECT
            CAST(admin_user_id AS CHAR) AS adminId,
            previous_status AS previousStatus,
            new_status AS newStatus,
            action,
            created_at AS createdAt
         FROM membership_status_logs
         WHERE membership_id = ?
         ORDER BY id`,
        [membershipId]
    );

    assert.equal(rows.length, 4);

    assert.ok(rows.every(
        row => row.adminId === adminId
    ));

    assert.ok(rows.every(
        row => row.createdAt
    ));

    assert.deepEqual(
        rows.map(row => row.action),
        ["suspend", "restore", "suspend", "restore"]
    );

    assert.deepEqual(
        rows.map(row => row.newStatus),
        ["suspended", "active", "suspended", "expired"]
    );
});

test("Rejected status changes create no audit records", async () => {
    const [[row]] = await pool.execute(
        `SELECT COUNT(*) AS total
         FROM membership_status_logs
         WHERE membership_id = ?`,
        [otherMembershipId]
    );

    assert.equal(Number(row.total), 0);
});

test("Failed suspension does not create an audit record", async () => {
    const [[before]] = await pool.execute(
        `SELECT COUNT(*) AS total
         FROM membership_status_logs
         WHERE membership_id = ?`,
        [membershipId]
    );

    await assert.rejects(
        admin.changeStatus(
            adminId,
            membershipId,
            { action: "suspend" }
        ),
        { code: "MEMBERSHIP_PAYMENT_PENDING" }
    );

    const [[after]] = await pool.execute(
        `SELECT COUNT(*) AS total
         FROM membership_status_logs
         WHERE membership_id = ?`,
        [membershipId]
    );

    assert.equal(
        Number(before.total),
        Number(after.total)
    );
});
