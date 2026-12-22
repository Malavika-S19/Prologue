const {
    test,
    before,
    after
} = require("node:test");

const assert = require("node:assert/strict");
const crypto = require("node:crypto");

if (
    process.env.NODE_ENV !== "test" ||
    process.env.DB_NAME !== "prologue_test_db" ||
    process.env.DB_USER !== "prologue_test_app" ||
    process.env.DB_HOST !== "localhost"
) {
    throw new Error("Unsafe notification test environment");
}

const pool = require("../config/db");

const notifications = require(
    "../models/notificationModel"
);

const {
    notifyUser
} = require("../services/notificationService");

const {
    runMembershipReminders
} = require("../services/membershipReminderService");

const {
    startMembershipReminderScheduler,
    stopMembershipReminderScheduler
} = require("../services/membershipReminderScheduler");

const users = [];
let member;
let other;
let first;
let safeDatabase = false;

async function createUser() {
    const suffix = crypto.randomBytes(8).toString("hex");

    await pool.execute(
        `INSERT INTO users (
            role_id,
            full_name,
            username,
            email,
            password_hash,
            email_verified_at,
            status
        ) VALUES (
            (SELECT id FROM roles WHERE name = 'user'),
            ?, ?, ?, ?, UTC_TIMESTAMP(), 'active'
        )`,
        [
            "Notification Test",
            "notify_" + suffix,
            suffix + "@example.invalid",
            "unused-test-password-hash"
        ]
    );

    const [[row]] = await pool.execute(
        `SELECT CAST(id AS CHAR) AS id
         FROM users WHERE username = ?`,
        ["notify_" + suffix]
    );

    users.push(row.id);

    return row.id;
}

function input(userId, key) {
    return {
        userId,
        type: "event_announcement",
        title: "Test announcement",
        message: "Test notification message.",
        referenceId: null,
        deduplicationKey: key
    };
}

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

    for (const table of [
        "notifications",
        "memberships"
    ]) {
        const [[row]] = await pool.query(
            "SELECT COUNT(*) AS total FROM " + table
        );

        assert.equal(Number(row.total), 0);
    }

    member = await createUser();
    other = await createUser();
});

after(async () => {
    try {
        await stopMembershipReminderScheduler();

        if (safeDatabase) {
            for (const id of users) {
                await pool.execute(
                    "DELETE FROM notifications WHERE user_id = ?",
                    [id]
                );

                await pool.execute(
                    "DELETE FROM users WHERE id = ?",
                    [id]
                );
            }
        }
    } finally {
        await pool.end();
    }
});

test("Empty membership reminder execution", async () => {
    assert.deepEqual(
        await runMembershipReminders(),
        { processed: 0, matched: 0 }
    );
});

test("Scheduler disabled in test environment", () => {
    assert.equal(
        startMembershipReminderScheduler(),
        false
    );
});

test("New user has no notifications", async () => {
    const result =
        await notifications.listNotifications(member);

    assert.equal(result.notifications.length, 0);
});

test("Create internal notification", async () => {
    first = await notifyUser(
        input(member, "test:first")
    );

    assert.ok(first.notificationId);
    assert.equal(first.readAt, null);
});

test("Duplicate notification preserves original", async () => {
    const duplicate = await notifyUser({
        ...input(member, "test:first"),
        title: "Changed title"
    });

    assert.equal(
        duplicate.notificationId,
        first.notificationId
    );

    assert.equal(duplicate.title, first.title);
});

test("Concurrent creation prevents duplicates", async () => {
    const results = await Promise.all(
        Array.from({ length: 5 }, () =>
            notifyUser(input(member, "test:concurrent"))
        )
    );

    assert.equal(
        new Set(results.map(row => row.notificationId)).size,
        1
    );
});

test("Same key allowed for another recipient", async () => {
    const result = await notifyUser(
        input(other, "test:first")
    );

    assert.notEqual(
        result.notificationId,
        first.notificationId
    );
});

test("Owner receives only personal notifications", async () => {
    const result =
        await notifications.listNotifications(member);

    assert.equal(result.notifications.length, 2);
});

test("Other user receives only own notification", async () => {
    const result =
        await notifications.listNotifications(other);

    assert.equal(result.notifications.length, 1);

    assert.notEqual(
        result.notifications[0].notificationId,
        first.notificationId
    );
});

test("Unread count is correct", async () => {
    assert.deepEqual(
        await notifications.getUnreadCount(member),
        { unreadCount: 2 }
    );
});

test("Other user cannot mark owner's notification", async () => {
    await assert.rejects(
        notifications.markAsRead(
            other,
            first.notificationId
        ),
        { code: "NOTIFICATION_NOT_FOUND" }
    );
});

test("Owner marks notification as read", async () => {
    const result = await notifications.markAsRead(
        member,
        first.notificationId
    );

    assert.ok(result.readAt);
});

test("Repeated read preserves timestamp", async () => {
    const a = await notifications.markAsRead(
        member,
        first.notificationId
    );

    const b = await notifications.markAsRead(
        member,
        first.notificationId
    );

    assert.deepEqual(a.readAt, b.readAt);
});

test("Read filter returns read notifications", async () => {
    const result = await notifications.listNotifications(
        member,
        { status: "read" }
    );

    assert.equal(result.notifications.length, 1);
    assert.ok(result.notifications[0].readAt);
});

test("Unread filter excludes read notifications", async () => {
    const result = await notifications.listNotifications(
        member,
        { status: "unread" }
    );

    assert.equal(result.notifications.length, 1);
    assert.equal(result.notifications[0].readAt, null);
});

test("Mark all notifications as read", async () => {
    assert.deepEqual(
        await notifications.markAllAsRead(member),
        { updatedCount: 1 }
    );

    assert.deepEqual(
        await notifications.getUnreadCount(member),
        { unreadCount: 0 }
    );
});

test("Mark all does not affect other user", async () => {
    assert.deepEqual(
        await notifications.getUnreadCount(other),
        { unreadCount: 1 }
    );
});

test("Repeated mark all is idempotent", async () => {
    assert.deepEqual(
        await notifications.markAllAsRead(member),
        { updatedCount: 0 }
    );
});

test("Notification pagination", async () => {
    for (let i = 0; i < 23; i++) {
        await notifyUser(
            input(member, "test:page:" + i)
        );
    }

    const a = await notifications.listNotifications(
        member,
        { page: "1" }
    );

    const b = await notifications.listNotifications(
        member,
        { page: "2" }
    );

    assert.equal(a.notifications.length, 20);
    assert.equal(a.hasMore, true);

    assert.equal(b.notifications.length, 5);
    assert.equal(b.hasMore, false);

    assert.equal(
        new Set(
            [...a.notifications, ...b.notifications]
                .map(row => row.notificationId)
        ).size,
        25
    );
});

test("Internal deduplication key is not exposed", async () => {
    const result =
        await notifications.listNotifications(member);

    for (const row of result.notifications) {
        assert.equal(
            Object.hasOwn(row, "deduplicationKey"),
            false
        );

        assert.equal(
            Object.hasOwn(row, "deduplication_key"),
            false
        );
    }
});

test("Suspended account cannot retrieve notifications", async () => {
    await pool.execute(
        "UPDATE users SET status = 'suspended' WHERE id = ?",
        [other]
    );

    try {
        await assert.rejects(
            notifications.listNotifications(other),
            { code: "MEMBERSHIP_FORBIDDEN" }
        );
    } finally {
        await pool.execute(
            "UPDATE users SET status = 'active' WHERE id = ?",
            [other]
        );
    }
});

test("Membership reminder lifecycle", async t => {
    let planId;

    const fixtures = [];

    async function createMembership(status, days) {
        const userId = await createUser();

        fixtures.push(userId);

        const suffix = crypto.randomBytes(8).toString("hex");

        if (status === "pending") {
            await pool.execute(
                `INSERT INTO memberships (
                    user_id,
                    register_number,
                    department,
                    terms_version,
                    terms_accepted_at,
                    status
                ) VALUES (
                    ?, ?, 'Computer Science',
                    'test-v1', UTC_TIMESTAMP(), 'pending'
                )`,
                [userId, "TEST-" + suffix]
            );
        } else {
            await pool.execute(
                `INSERT INTO memberships (
                    user_id,
                    plan_id,
                    register_number,
                    department,
                    terms_version,
                    terms_accepted_at,
                    status,
                    joined_at,
                    start_at,
                    expires_at
                ) VALUES (
                    ?, ?, ?, 'Computer Science',
                    'test-v1', UTC_TIMESTAMP(), ?,
                    DATE_SUB(UTC_TIMESTAMP(), INTERVAL 60 DAY),
                    DATE_SUB(UTC_TIMESTAMP(), INTERVAL 30 DAY),
                    DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? DAY)
                )`,
                [
                    userId,
                    planId,
                    "TEST-" + suffix,
                    status,
                    days
                ]
            );
        }

        return userId;
    }

    async function getTypes(userId) {
        const result =
            await notifications.listNotifications(userId);

        return result.notifications.map(row => row.type);
    }

    try {
        const [[existing]] = await pool.query(
            "SELECT COUNT(*) AS total FROM membership_plans"
        );

        assert.equal(Number(existing.total), 0);

        await pool.execute(
            `INSERT INTO membership_plans (
                name,
                billing_period,
                amount_minor,
                currency,
                benefits,
                is_active
            ) VALUES (
                'Reminder Test Plan',
                'monthly',
                10000,
                'INR',
                'Test benefits only',
                TRUE
            )`
        );

        const [[plan]] = await pool.execute(
            `SELECT CAST(id AS CHAR) AS id
             FROM membership_plans
             WHERE name = 'Reminder Test Plan'`
        );

        planId = plan.id;

        const upcoming =
            await createMembership("active", 3);

        const future =
            await createMembership("active", 20);

        const expired =
            await createMembership("active", -1);

        const storedExpired =
            await createMembership("expired", -2);

        const suspended =
            await createMembership("suspended", 2);

        const pending =
            await createMembership("pending", 0);

        const inactive =
            await createMembership("active", 2);

        await pool.execute(
            `UPDATE users
             SET status = 'suspended'
             WHERE id = ?`,
            [inactive]
        );

        const unverified =
            await createMembership("active", 2);

        await pool.execute(
            `UPDATE users
             SET email_verified_at = NULL
             WHERE id = ?`,
            [unverified]
        );

        await t.test("Reminder job processes eligible memberships", async () => {
            const result = await runMembershipReminders();

            assert.equal(result.processed, 3);
            assert.equal(result.matched, 3);
        });

        await t.test("Upcoming expiry generates renewal reminder", async () => {
            assert.deepEqual(
                await getTypes(upcoming),
                ["membership_renewal"]
            );
        });

        await t.test("Distant expiry generates no reminder", async () => {
            assert.deepEqual(
                await getTypes(future),
                []
            );
        });

        await t.test("Past expiry generates expiry notification", async () => {
            assert.deepEqual(
                await getTypes(expired),
                ["membership_expiry"]
            );
        });

        await t.test("Stored expired membership is supported", async () => {
            assert.deepEqual(
                await getTypes(storedExpired),
                ["membership_expiry"]
            );
        });

        await t.test("Suspended membership is excluded", async () => {
            assert.deepEqual(
                await getTypes(suspended),
                []
            );
        });

        await t.test("Pending membership is excluded", async () => {
            assert.deepEqual(
                await getTypes(pending),
                []
            );
        });

        await t.test("Suspended and unverified accounts are excluded", async () => {
            for (const userId of [inactive, unverified]) {
                const [[row]] = await pool.execute(
                    `SELECT COUNT(*) AS total
                     FROM notifications
                     WHERE user_id = ?`,
                    [userId]
                );

                assert.equal(Number(row.total), 0);
            }
        });

        await t.test("Repeated and concurrent jobs prevent duplicates", async () => {
            await Promise.all([
                runMembershipReminders(),
                runMembershipReminders(),
                runMembershipReminders()
            ]);

            assert.deepEqual(
                await getTypes(upcoming),
                ["membership_renewal"]
            );

            assert.deepEqual(
                await getTypes(expired),
                ["membership_expiry"]
            );
        });

        await t.test("Reminder job does not modify membership dates", async () => {
            const [[before]] = await pool.execute(
                `SELECT status, expires_at
                 FROM memberships
                 WHERE user_id = ?`,
                [upcoming]
            );

            await runMembershipReminders();

            const [[after]] = await pool.execute(
                `SELECT status, expires_at
                 FROM memberships
                 WHERE user_id = ?`,
                [upcoming]
            );

            assert.deepEqual(after, before);
        });

        await t.test("Renewed membership is eligible for a new reminder", async () => {
            await pool.execute(
                `UPDATE memberships
                 SET expires_at = DATE_ADD(
                     UTC_TIMESTAMP(),
                     INTERVAL 6 DAY
                 )
                 WHERE user_id = ?`,
                [upcoming]
            );

            await runMembershipReminders();

            assert.deepEqual(
                await getTypes(upcoming),
                [
                    "membership_renewal",
                    "membership_renewal"
                ]
            );
        });

    } finally {
        for (const userId of fixtures) {
            await pool.execute(
                "DELETE FROM notifications WHERE user_id = ?",
                [userId]
            );

            await pool.execute(
                "DELETE FROM memberships WHERE user_id = ?",
                [userId]
            );
        }

        if (planId) {
            await pool.execute(
                "DELETE FROM membership_plans WHERE id = ?",
                [planId]
            );
        }
    }
});

test("Notification HTTP security", async t => {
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

    const origin = process.env.FRONTEND_URL;

    let server;

    async function createCookie(userId) {
        const [[user]] = await pool.execute(
            "SELECT email FROM users WHERE id = ?",
            [userId]
        );

        const sessionId = await createSession(
            userId,
            "unused-test-password-hash",
            "Notification HTTP integration test",
            user.email
        );

        assert.ok(sessionId);

        return COOKIE_NAME + "=" +
            generateToken(userId, sessionId);
    }

    try {
        const ownerCookie = await createCookie(member);
        const otherCookie = await createCookie(other);

        server = await new Promise(resolve => {
            const instance = app.listen(
                0,
                "127.0.0.1",
                () => resolve(instance)
            );
        });

        const base =
            "http://127.0.0.1:" +
            server.address().port +
            "/api/notifications";

        async function request(path, options = {}) {
            const headers = {
                Origin: options.origin ?? origin,
                "Content-Type": "application/json"
            };

            if (options.cookie) {
                headers.Cookie = options.cookie;
            }

            return fetch(base + path, {
                method: options.method || "GET",
                headers,
                redirect: "manual",
                signal: AbortSignal.timeout(10000),
                body: options.body === undefined
                    ? undefined
                    : JSON.stringify(options.body)
            });
        }

        await t.test("Guest cannot list notifications", async () => {
            const response = await request("");

            assert.equal(response.status, 401);
        });

        await t.test("Guest cannot get unread count", async () => {
            const response = await request("/unread-count");

            assert.equal(response.status, 401);
        });

        await t.test("Guest cannot mark notification as read", async () => {
            const response = await request(
                "/" + first.notificationId + "/read",
                { method: "PATCH" }
            );

            assert.equal(response.status, 401);
        });

        await t.test("Guest cannot mark all as read", async () => {
            const response = await request("/read-all", {
                method: "PATCH"
            });

            assert.equal(response.status, 401);
        });

        await t.test("Owner can list notifications", async () => {
            const response = await request("", {
                cookie: ownerCookie
            });

            assert.equal(response.status, 200);

            const body = await response.json();

            assert.equal(body.success, true);
            assert.equal(
                body.data.notifications.length,
                20
            );
        });

        await t.test("Notification responses cannot be cached", async () => {
            const response = await request("", {
                cookie: ownerCookie
            });

            assert.equal(
                response.headers.get("cache-control"),
                "no-store"
            );
        });

        await t.test("Other user sees only own notifications", async () => {
            const response = await request("", {
                cookie: otherCookie
            });

            assert.equal(response.status, 200);

            const body = await response.json();

            assert.equal(
                body.data.notifications.length,
                1
            );

            assert.notEqual(
                body.data.notifications[0].notificationId,
                first.notificationId
            );
        });

        await t.test("Other user cannot modify owner notification", async () => {
            const response = await request(
                "/" + first.notificationId + "/read",
                {
                    method: "PATCH",
                    cookie: otherCookie
                }
            );

            assert.equal(response.status, 404);
        });

        await t.test("Cross-origin write is rejected", async () => {
            const response = await request("/read-all", {
                method: "PATCH",
                cookie: ownerCookie,
                origin: "https://untrusted.example.invalid"
            });

            assert.equal(response.status, 403);
        });

        await t.test("Invalid pagination is rejected", async () => {
            const response = await request("?page=-1", {
                cookie: ownerCookie
            });

            assert.equal(response.status, 400);
        });

        await t.test("Invalid status filter is rejected", async () => {
            const response = await request("?status=invalid", {
                cookie: ownerCookie
            });

            assert.equal(response.status, 400);
        });

        await t.test("User ID injection is rejected", async () => {
            const response = await request(
                "?userId=" + other,
                { cookie: ownerCookie }
            );

            assert.equal(response.status, 400);
        });

        await t.test("Invalid notification ID is rejected", async () => {
            const response = await request("/0/read", {
                method: "PATCH",
                cookie: ownerCookie
            });

            assert.equal(response.status, 400);
        });

        await t.test("Owner can retrieve unread count", async () => {
            const response = await request("/unread-count", {
                cookie: ownerCookie
            });

            assert.equal(response.status, 200);

            const body = await response.json();

            assert.equal(body.data.unreadCount, 23);
        });

        await t.test("Owner can mark a notification as read", async () => {
            const response = await request(
                "/" + first.notificationId + "/read",
                {
                    method: "PATCH",
                    cookie: ownerCookie
                }
            );

            assert.equal(response.status, 200);

            const body = await response.json();

            assert.ok(body.data.readAt);
        });

        await t.test("Public notification creation is unavailable", async () => {
            const response = await request("", {
                method: "POST",
                cookie: ownerCookie,
                body: input(other, "unauthorized:create")
            });

            assert.equal(response.status, 404);
        });

        await t.test("Owner can mark all notifications as read", async () => {
            const response = await request("/read-all", {
                method: "PATCH",
                cookie: ownerCookie
            });

            assert.equal(response.status, 200);

            const body = await response.json();

            assert.equal(body.data.updatedCount, 23);
        });

        await t.test("Unread count becomes zero", async () => {
            const response = await request("/unread-count", {
                cookie: ownerCookie
            });

            assert.equal(response.status, 200);

            const body = await response.json();

            assert.equal(body.data.unreadCount, 0);
        });

        await t.test("Other user's unread count is unchanged", async () => {
            const response = await request("/unread-count", {
                cookie: otherCookie
            });

            assert.equal(response.status, 200);

            const body = await response.json();

            assert.equal(body.data.unreadCount, 1);
        });

    } finally {
        if (server) {
            await new Promise(resolve => {
                server.close(resolve);
                server.closeAllConnections();
            });
        }

        for (const userId of [member, other]) {
            await pool.execute(
                "DELETE FROM user_sessions WHERE user_id = ?",
                [userId]
            );
        }
    }
});
