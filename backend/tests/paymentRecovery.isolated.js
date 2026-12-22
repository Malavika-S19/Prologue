const { test, before, after, mock } = require("node:test");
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



const config = require("../config/razorpay");

let gatewayCalls = 0;
let captured = false;
let missingOrder = false;
let authorized = false;
let wrongAmount = false;
let gatewayFailure = false;

const gatewayOrderId = "order_Recovery" + suffix;
const gatewayPaymentId = "pay_Recovery" + suffix;

mock.method(config, "getPaymentConfig", () => {
    if (process.env.ENABLE_MEMBERSHIP_PAYMENTS !== "true") {
        throw Object.assign(
            new Error("MEMBERSHIP_PAYMENTS_DISABLED"),
            { code: "MEMBERSHIP_PAYMENTS_DISABLED" }
        );
    }

    return {
        mode: "test",
        keyId: "rzp_test_Fictional123",
        keySecret: "fictional-secret"
    };
});

function gatewayOrder() {
    return {
        id: gatewayOrderId,
        receipt: "membership_" + reserved.paymentId,
        amount: wrongAmount ? 1 : 10000,
        currency: "INR",
        status: captured ? "paid" : "created"
    };
}

function gatewayPayment() {
    return {
        id: gatewayPaymentId,
        order_id: gatewayOrderId,
        amount: 10000,
        currency: "INR",
        status: authorized ? "authorized" : "captured",
        captured: !authorized,
        amount_refunded: 0,
        refund_status: null
    };
}

mock.method(config, "getRazorpay", () => ({
    orders: {
        all: async input => {
            gatewayCalls++;

            assert.equal(
                input.receipt,
                "membership_" + reserved.paymentId
            );

            if (gatewayFailure) {
                throw new Error("Mock network failure");
            }

            const items = missingOrder
                ? []
                : [gatewayOrder()];

            return {
                count: items.length,
                items
            };
        },

        fetch: async id => {
            gatewayCalls++;
            assert.equal(id, gatewayOrderId);
            return gatewayOrder();
        },

        fetchPayments: async id => {
            gatewayCalls++;
            assert.equal(id, gatewayOrderId);

            const items = captured || authorized
                ? [gatewayPayment()]
                : [];

            return {
                count: items.length,
                items
            };
        }
    },

    payments: {
        fetch: async id => {
            gatewayCalls++;
            assert.equal(id, gatewayPaymentId);
            return gatewayPayment();
        }
    }
}));

const orders = require("../models/paymentOrderModel");

const {
    recoverMembershipPayment
} = require("../services/paymentRecoveryService");

const {
    getRecoveryTarget
} = require("../models/paymentRecoveryModel");

function recoveryInput() {
    return {
        transactionId: reserved.paymentId
    };
}

test("Reserve interrupted payment", async () => {
    reserved = await orders.reserveOrder(
        memberId,
        orderRequest(),
        "test"
    );

    assert.equal(reserved.status, "creating");
    assert.equal(reserved.orderId, null);
});

test("Disabled recovery rejects payment", async () => {
    await assert.rejects(
        recoverMembershipPayment(
            memberId,
            recoveryInput()
        ),
        { code: "MEMBERSHIP_PAYMENTS_DISABLED" }
    );

    assert.equal(gatewayCalls, 0);
});

test("Recovery target belongs to owner", async () => {
    const result = await getRecoveryTarget(
        memberId,
        reserved.paymentId
    );

    assert.equal(result.status, "creating");
    assert.equal(result.transactionId, reserved.paymentId);
});

test("Another member cannot recover transaction", async () => {
    process.env.ENABLE_MEMBERSHIP_PAYMENTS = "true";

    const previousCalls = gatewayCalls;

    await assert.rejects(
        recoverMembershipPayment(
            otherId,
            recoveryInput()
        ),
        { code: "PAYMENT_NOT_FOUND" }
    );

    assert.equal(gatewayCalls, previousCalls);
});

test("Unregistered user cannot recover transaction", async () => {
    await assert.rejects(
        recoverMembershipPayment(
            guestId,
            recoveryInput()
        ),
        { code: "MEMBERSHIP_NOT_REGISTERED" }
    );
});

test("Client cannot inject payment amount", async () => {
    const previousCalls = gatewayCalls;

    await assert.rejects(
        recoverMembershipPayment(memberId, {
            ...recoveryInput(),
            amountMinor: 1
        }),
        { code: "INVALID_PAYMENT_INPUT" }
    );

    assert.equal(gatewayCalls, previousCalls);
});

test("Missing gateway order remains unresolved", async () => {
    missingOrder = true;

    try {
        await assert.rejects(
            recoverMembershipPayment(
                memberId,
                recoveryInput()
            ),
            {
                code:
                    "PAYMENT_ORDER_RECONCILIATION_REQUIRED"
            }
        );

        const target = await getRecoveryTarget(
            memberId,
            reserved.paymentId
        );

        assert.equal(target.status, "creating");
        assert.equal(target.orderId, null);
    } finally {
        missingOrder = false;
    }
});

test("Gateway network failure preserves reservation", async () => {
    gatewayFailure = true;

    try {
        await assert.rejects(
            recoverMembershipPayment(
                memberId,
                recoveryInput()
            ),
            { code: "PAYMENT_GATEWAY_UNAVAILABLE" }
        );

        const target = await getRecoveryTarget(
            memberId,
            reserved.paymentId
        );

        assert.equal(target.status, "creating");
    } finally {
        gatewayFailure = false;
    }
});

test("Wrong gateway amount cannot attach order", async () => {
    wrongAmount = true;

    try {
        await assert.rejects(
            recoverMembershipPayment(
                memberId,
                recoveryInput()
            ),
            { code: "PAYMENT_ORDER_RESPONSE_INVALID" }
        );

        const target = await getRecoveryTarget(
            memberId,
            reserved.paymentId
        );

        assert.equal(target.orderId, null);
    } finally {
        wrongAmount = false;
    }
});

test("Recover original unpaid order", async () => {
    const result = await recoverMembershipPayment(
        memberId,
        recoveryInput()
    );

    assert.equal(result.paymentStatus, "created");
    assert.equal(result.paymentRequired, true);
    assert.equal(result.checkout.orderId, gatewayOrderId);
    assert.equal(result.checkout.amountMinor, 10000);
    assert.equal(Object.hasOwn(result.checkout, "keySecret"), false);
});

test("Unpaid recovery does not activate membership", async () => {
    const result = await membership.getMembership(memberId);

    assert.equal(result.membership.status, "pending");
    assert.equal(result.membership.expiresAt, null);
});

test("Authorized payment cannot reopen checkout", async () => {
    authorized = true;

    try {
        await assert.rejects(
            recoverMembershipPayment(
                memberId,
                recoveryInput()
            ),
            { code: "PAYMENT_AUTHORIZATION_PENDING" }
        );
    } finally {
        authorized = false;
    }
});

test("Captured payment activates membership exactly once", async () => {
    captured = true;

    const results = await Promise.all([
        recoverMembershipPayment(
            memberId,
            recoveryInput()
        ),
        recoverMembershipPayment(
            memberId,
            recoveryInput()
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

    assert.ok(results.every(
        r => r.membership.status === "active"
    ));
});

test("Recovered payment is stored as verified", async () => {
    const [[row]] = await pool.execute(
        `SELECT status, gateway_payment_id,
                verified_at, applied_at
         FROM payment_transactions
         WHERE id = ?`,
        [reserved.paymentId]
    );

    assert.equal(row.status, "verified");
    assert.equal(row.gateway_payment_id, gatewayPaymentId);
    assert.ok(row.verified_at);
    assert.ok(row.applied_at);
});

test("Repeated recovery preserves expiry", async () => {
    const before = await membership.getMembership(memberId);

    const result = await recoverMembershipPayment(
        memberId,
        recoveryInput()
    );

    assert.equal(result.alreadyApplied, true);

    const after = await membership.getMembership(memberId);

    assert.deepEqual(
        before.membership.expiresAt,
        after.membership.expiresAt
    );
});

test("Recovery does not create duplicate transactions", async () => {
    const [[row]] = await pool.query(
        "SELECT COUNT(*) AS total FROM payment_transactions"
    );

    assert.equal(Number(row.total), 1);
});

test("Recovery HTTP security", async t => {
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

        const url =
            "http://127.0.0.1:" +
            server.address().port +
            "/api/membership/payments/recover";

        async function cookie(userId) {
            const [[user]] = await pool.execute(
                "SELECT email FROM users WHERE id = ?",
                [userId]
            );

            const sid = await createSession(
                userId,
                "unused-test-password-hash",
                "Recovery integration test",
                user.email
            );

            assert.ok(sid);

            return COOKIE_NAME + "=" +
                generateToken(userId, sid);
        }

        const memberCookie = await cookie(memberId);
        const otherCookie = await cookie(otherId);

        async function request(
            session,
            body = recoveryInput(),
            origin = process.env.FRONTEND_URL
        ) {
            const headers = {
                Origin: origin,
                "Content-Type": "application/json"
            };

            if (session) {
                headers.Cookie = session;
            }

            const response = await fetch(url, {
                method: "POST",
                headers,
                body: JSON.stringify(body),
                signal: AbortSignal.timeout(10000)
            });

            return {
                status: response.status,
                data: await response.json(),
                cacheControl:
                    response.headers.get("cache-control")
            };
        }

        await t.test("Guest recovery rejected", async () => {
            const result = await request(null);
            assert.equal(result.status, 401);
        });

        await t.test("Cross-origin recovery rejected", async () => {
            const result = await request(
                memberCookie,
                recoveryInput(),
                "https://untrusted.example"
            );

            assert.equal(result.status, 403);
        });

        await t.test("Other member recovery rejected", async () => {
            const result = await request(otherCookie);
            assert.equal(result.status, 404);
        });

        await t.test("Injected amount rejected", async () => {
            const result = await request(memberCookie, {
                ...recoveryInput(),
                amountMinor: 1
            });

            assert.equal(result.status, 400);
        });

        await t.test("Owner can recover verified payment", async () => {
            const result = await request(memberCookie);

            assert.equal(result.status, 200);
            assert.equal(result.data.success, true);
            assert.equal(result.data.data.alreadyApplied, true);
            assert.ok(result.cacheControl.includes("no-store"));
        });

        await t.test("Disabled recovery returns 503", async () => {
            process.env.ENABLE_MEMBERSHIP_PAYMENTS = "false";

            const result = await request(memberCookie);

            assert.equal(result.status, 503);
        });
    } finally {
        process.env.ENABLE_MEMBERSHIP_PAYMENTS = "false";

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
