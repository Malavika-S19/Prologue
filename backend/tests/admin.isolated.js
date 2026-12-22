"use strict";

const {
    test,
    before,
    after
} = require("node:test");

const assert = require("node:assert/strict");
const crypto = require("node:crypto");

assert.equal(process.env.NODE_ENV, "test");
assert.equal(process.env.DB_NAME, "prologue_test_db");
assert.equal(process.env.DB_USER, "prologue_test_app");
assert.equal(process.env.DB_HOST, "localhost");

const pool = require("../config/db");
const dashboard = require("../models/adminDashboardModel");
const users = require("../models/adminUserModel");

const {
    createSession,
    findActiveSession
} = require("../models/sessionModel");

const {
    generateToken
} = require("../utils/tokenUtils");

const {
    COOKIE_NAME
} = require("../utils/cookieUtils");

const app = require("../server");

const fixtures = [];
const passwordHash = "unused-test-password-hash";

let safeDatabase = false;
let admin;
let otherAdmin;
let member;
let moderator;
let deactivated;
let session;
let server;
let baseUrl;
let adminCookie;
let memberCookie;
let moderatorCookie;
let baseline;

async function createUser(role, status = "active") {
    const suffix = crypto.randomBytes(8).toString("hex");
    const username = "admtest_" + suffix;
    const email = username + "@example.invalid";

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
            ?
        )
    `, [
        role,
        "Administrator Integration Test",
        username,
        email,
        passwordHash,
        status
    ]);

    const [[row]] = await pool.execute(`
        SELECT CAST(id AS CHAR) AS id
        FROM users
        WHERE username = ?
    `, [username]);

    const user = {
        id: row.id,
        username,
        email
    };

    fixtures.push(user);

    return user;
}

async function newSession(user) {
    return createSession(
        user.id,
        passwordHash,
        "Administrator integration test",
        user.email
    );
}

async function cookie(user) {
    const sid = await newSession(user);

    return COOKIE_NAME + "=" +
        generateToken(user.id, sid);
}

async function request(
    path,
    cookieValue,
    method = "GET",
    body,
    origin = process.env.FRONTEND_URL
) {
    const headers = {};

    if (cookieValue) {
        headers.Cookie = cookieValue;
    }

    if (origin) {
        headers.Origin = origin;
    }

    if (body !== undefined) {
        headers["Content-Type"] = "application/json";
    }

    return fetch(baseUrl + path, {
        method,
        headers,
        body: body === undefined
            ? undefined
            : JSON.stringify(body),
        redirect: "manual",
        signal: AbortSignal.timeout(10000)
    });
}

const suspend = {
    action: "suspend",
    reason: "Isolated account suspension test"
};

const restore = {
    action: "restore",
    reason: "Isolated account restoration test"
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

    admin = await createUser("admin");
    baseline = await dashboard.getDashboard(admin.id);

    otherAdmin = await createUser("admin");
    member = await createUser("user");
    moderator = await createUser("moderator");
    deactivated = await createUser("user", "deactivated");

    session = await newSession(member);

    adminCookie = await cookie(admin);
    memberCookie = await cookie(member);
    moderatorCookie = await cookie(moderator);

    await new Promise((resolve, reject) => {
        server = app.listen(0, "127.0.0.1", resolve);
        server.once("error", reject);
    });

    baseUrl = "http://127.0.0.1:" +
        server.address().port;
});

after(async () => {
    try {
        if (server) {
            await new Promise(resolve => {
                server.close(resolve);
                server.closeAllConnections();
            });
        }

        if (safeDatabase) {
            for (const user of fixtures) {
                await pool.execute(`
                    DELETE FROM user_status_logs
                    WHERE user_id = ?
                       OR admin_user_id = ?
                `, [user.id, user.id]);

                await pool.execute(
                    "DELETE FROM user_sessions WHERE user_id = ?",
                    [user.id]
                );
            }

            for (const user of fixtures) {
                await pool.execute(
                    "DELETE FROM users WHERE id = ?",
                    [user.id]
                );
            }
        }
    } finally {
        await pool.end();
    }
});

test("Dashboard executes all SQL queries", async () => {
    const result = await dashboard.getDashboard(admin.id);

    assert.equal(
        result.users.total,
        baseline.users.total + 4
    );

    assert.equal(
        result.users.active,
        baseline.users.active + 3
    );

    assert.equal(
        result.users.deactivated,
        baseline.users.deactivated + 1
    );

    assert.equal(result.payments.currency, "INR");

    assert.equal(
        typeof result.payments.verifiedTestAmountMinor,
        "string"
    );

    assert.equal(
        typeof result.payments.verifiedLiveAmountMinor,
        "string"
    );

    assert.equal(
        typeof result.storyReports.pending,
        "number"
    );
});

test("Ordinary user cannot access dashboard model", async () => {
    await assert.rejects(
        dashboard.getDashboard(member.id),
        { code: "ADMIN_FORBIDDEN" }
    );
});

test("Moderator cannot access administrator dashboard", async () => {
    await assert.rejects(
        dashboard.getDashboard(moderator.id),
        { code: "ADMIN_FORBIDDEN" }
    );
});

test("Administrator can search users", async () => {
    const result = await users.listUsers(admin.id, {
        search: member.username
    });

    assert.equal(result.users.length, 1);
    assert.equal(result.users[0].userId, member.id);
});

test("Search input cannot inject SQL", async () => {
    const result = await users.listUsers(admin.id, {
        search: "' OR 1=1 --"
    });

    assert.equal(result.users.length, 0);
});

test("Role and status filters", async () => {
    const result = await users.listUsers(admin.id, {
        role: "user",
        status: "deactivated",
        search: deactivated.username
    });

    assert.equal(result.users.length, 1);
    assert.equal(result.users[0].userId, deactivated.id);
});

test("Administrator can view account details", async () => {
    const result = await users.getUser(admin.id, member.id);

    assert.equal(result.userId, member.id);
    assert.equal(result.email, member.email);

    for (const key of [
        "password_hash",
        "passwordHash",
        "password",
        "token",
        "otp"
    ]) {
        assert.equal(Object.hasOwn(result, key), false);
    }
});

test("Ordinary user cannot list accounts", async () => {
    await assert.rejects(
        users.listUsers(member.id),
        { code: "ADMIN_FORBIDDEN" }
    );
});

test("Administrator cannot suspend own account", async () => {
    await assert.rejects(
        users.changeUserStatus(admin.id, admin.id, suspend),
        { code: "ADMIN_SELF_ACTION_FORBIDDEN" }
    );
});

test("Administrator cannot suspend another administrator", async () => {
    await assert.rejects(
        users.changeUserStatus(
            admin.id,
            otherAdmin.id,
            suspend
        ),
        { code: "ADMIN_TARGET_PROTECTED" }
    );
});

test("Deactivated account cannot be restored by administrator", async () => {
    await assert.rejects(
        users.changeUserStatus(
            admin.id,
            deactivated.id,
            restore
        ),
        { code: "ADMIN_INVALID_STATUS_TRANSITION" }
    );
});

test("Ordinary user cannot suspend another account", async () => {
    await assert.rejects(
        users.changeUserStatus(
            member.id,
            moderator.id,
            suspend
        ),
        { code: "ADMIN_FORBIDDEN" }
    );
});

test("Guest administrator dashboard request is rejected", async () => {
    const response = await request("/api/admin/dashboard");

    assert.equal(response.status, 401);
});

test("Ordinary user dashboard HTTP access is rejected", async () => {
    const response = await request(
        "/api/admin/dashboard",
        memberCookie
    );

    assert.equal(response.status, 403);
});

test("Moderator administrator access is rejected", async () => {
    const response = await request(
        "/api/admin/users",
        moderatorCookie
    );

    assert.equal(response.status, 403);
});

test("Administrator dashboard HTTP access", async () => {
    const response = await request(
        "/api/admin/dashboard",
        adminCookie
    );

    assert.equal(response.status, 200);

    assert.equal(
        response.headers.get("cache-control"),
        "no-store"
    );

    const body = await response.json();

    assert.equal(body.success, true);
    assert.ok(body.data.storyReports);
});

test("Unknown dashboard query is rejected", async () => {
    const response = await request(
        "/api/admin/dashboard?unexpected=true",
        adminCookie
    );

    assert.equal(response.status, 400);
});

test("Invalid administrator user filter is rejected", async () => {
    const response = await request(
        "/api/admin/users?role=superadmin",
        adminCookie
    );

    assert.equal(response.status, 400);
});

test("Invalid user identifier is rejected", async () => {
    const response = await request(
        "/api/admin/users/not-an-id",
        adminCookie
    );

    assert.equal(response.status, 400);
});

test("Unexpected user details query is rejected", async () => {
    const response = await request(
        "/api/admin/users/" + member.id + "?extra=1",
        adminCookie
    );

    assert.equal(response.status, 400);
});

test("Administrator user list HTTP access", async () => {
    const response = await request(
        "/api/admin/users?search=" + member.username,
        adminCookie
    );

    assert.equal(response.status, 200);

    const body = await response.json();

    assert.equal(body.data.users.length, 1);
    assert.equal(body.data.users[0].userId, member.id);
});

test("Administrator user details HTTP access", async () => {
    const response = await request(
        "/api/admin/users/" + member.id,
        adminCookie
    );

    assert.equal(response.status, 200);

    const body = await response.json();

    assert.equal(body.data.userId, member.id);
});

test("Cross-origin account suspension is rejected", async () => {
    const response = await request(
        "/api/admin/users/" + member.id + "/status",
        adminCookie,
        "PATCH",
        suspend,
        "https://example.invalid"
    );

    assert.equal(response.status, 403);

    const user = await users.getUser(admin.id, member.id);

    assert.equal(user.status, "active");
});

test("Suspension without reason is rejected", async () => {
    const response = await request(
        "/api/admin/users/" + member.id + "/status",
        adminCookie,
        "PATCH",
        { action: "suspend" }
    );

    assert.equal(response.status, 400);
});

test("Administrator suspends user and revokes sessions", async () => {
    const response = await request(
        "/api/admin/users/" + member.id + "/status",
        adminCookie,
        "PATCH",
        suspend
    );

    assert.equal(response.status, 200);

    const body = await response.json();

    assert.equal(body.data.status, "suspended");
    assert.ok(body.data.revokedSessions >= 2);

    const user = await users.getUser(admin.id, member.id);

    assert.equal(user.status, "suspended");

    assert.ok(
        !(await findActiveSession(member.id, session))
    );

    const [[row]] = await pool.execute(`
        SELECT COUNT(*) AS total
        FROM user_sessions
        WHERE user_id = ?
          AND revoked_at IS NULL
    `, [member.id]);

    assert.equal(Number(row.total), 0);
});

test("Suspended user cannot use old authentication cookie", async () => {
    const response = await request(
        "/api/auth/me",
        memberCookie
    );

    assert.equal(response.status, 401);
});

test("Repeated suspension is rejected", async () => {
    await assert.rejects(
        users.changeUserStatus(
            admin.id,
            member.id,
            suspend
        ),
        { code: "ADMIN_INVALID_STATUS_TRANSITION" }
    );
});

test("Suspension is recorded in audit table", async () => {
    const [rows] = await pool.execute(`
        SELECT
            CAST(admin_user_id AS CHAR) AS adminId,
            previous_status AS previousStatus,
            new_status AS newStatus,
            action,
            reason
        FROM user_status_logs
        WHERE user_id = ?
    `, [member.id]);

    assert.equal(rows.length, 1);
    assert.equal(rows[0].adminId, admin.id);
    assert.equal(rows[0].previousStatus, "active");
    assert.equal(rows[0].newStatus, "suspended");
    assert.equal(rows[0].action, "suspend");
    assert.equal(rows[0].reason, suspend.reason);
});

test("Administrator restores suspended user", async () => {
    const response = await request(
        "/api/admin/users/" + member.id + "/status",
        adminCookie,
        "PATCH",
        restore
    );

    assert.equal(response.status, 200);

    const body = await response.json();

    assert.equal(body.data.status, "active");
});

test("Restoration does not reactivate revoked sessions", async () => {
    const response = await request(
        "/api/auth/me",
        memberCookie
    );

    assert.equal(response.status, 401);
});

test("Restored account can create a fresh session", async () => {
    const freshCookie = await cookie(member);

    const response = await request(
        "/api/auth/me",
        freshCookie
    );

    assert.equal(response.status, 200);
});

test("Both account status transitions are audited", async () => {
    const [rows] = await pool.execute(`
        SELECT action, reason
        FROM user_status_logs
        WHERE user_id = ?
        ORDER BY id
    `, [member.id]);

    assert.equal(rows.length, 2);
    assert.equal(rows[0].action, "suspend");
    assert.equal(rows[1].action, "restore");
    assert.equal(rows[1].reason, restore.reason);
});

test("Administrator can suspend and restore moderator", async () => {
    const first = await users.changeUserStatus(
        admin.id,
        moderator.id,
        suspend
    );

    assert.equal(first.status, "suspended");

    const second = await users.changeUserStatus(
        admin.id,
        moderator.id,
        restore
    );

    assert.equal(second.status, "active");
});
