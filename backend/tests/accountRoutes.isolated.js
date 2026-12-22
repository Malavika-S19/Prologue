const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

if (
    process.env.NODE_ENV !== "test" ||
    process.env.DB_HOST !== "localhost" ||
    process.env.DB_NAME !== "prologue_test_db" ||
    process.env.DB_USER !== "prologue_test_app"
) {
    throw new Error("Isolated test database required.");
}

process.env.EMAIL_MODE = "test";
process.env.ENABLE_ACCOUNT_CLEANUP = "false";
process.env.ENABLE_PERMANENT_DELETION = "false";
process.env.ENABLE_MEDIA_CLEANUP = "false";
process.env.ENABLE_MEMBERSHIP_REMINDERS = "false";
process.env.ENABLE_MEMBERSHIP_PAYMENTS = "false";

const pool = require("../config/db");

require("node:test").before(async () => {
    const [rows] = await pool.query(
        "SELECT DATABASE() AS db, CURRENT_USER() AS db_user"
    );

    assert.equal(rows[0].db, "prologue_test_db");
    assert.equal(rows[0].db_user, "prologue_test_app@localhost");
});

const emailService = require("../services/emailService");

const capturedEmails = [];
const originalSend = emailService.sendOTPEmail;

emailService.sendOTPEmail = async (email, otp, purpose) => {
    const result = await originalSend(email, otp, purpose);
    capturedEmails.push({ email, otp, purpose });
    return result;
};

const app = require("../server");

const unique = crypto.randomBytes(6).toString("hex");

const account = {
    full_name: "Temporary Account Test User",
    username: "acctest_" + unique,
    email: "acctest_" + unique + "@example.com",
    password: "TestPassword@123",
    confirm_password: "TestPassword@123"
};

let server;
let baseURL;
let cookie;

async function request(method, path, body, sessionCookie) {
    const headers = {
        "Content-Type": "application/json",
        Origin: process.env.FRONTEND_URL
    };

    if (sessionCookie) {
        headers.Cookie = sessionCookie;
    }

    const response = await fetch(baseURL + path, {
        method,
        headers,
        body: body === undefined
            ? undefined
            : JSON.stringify(body)
    });

    return {
        status: response.status,
        body: await response.json(),
        cookie: response.headers.get("set-cookie")
    };
}

before(async () => {
    server = app.listen(0, "127.0.0.1");

    await new Promise((resolve, reject) => {
        server.once("listening", resolve);
        server.once("error", reject);
    });

    baseURL = "http://127.0.0.1:" + server.address().port;

    const registration = await request(
        "POST", "/api/auth/register", account
    );

    assert.equal(registration.status, 201);

    const verification = capturedEmails.find(
        item => item.email === account.email &&
                item.purpose === "email_verification"
    );

    assert.ok(verification, "Expected simulated verification OTP");

    const verified = await request(
        "POST",
        "/api/auth/verify-email",
        {
            email: account.email,
            otp: verification.otp
        }
    );

    assert.equal(verified.status, 200);

    const login = await request(
        "POST",
        "/api/auth/login",
        {
            identifier: account.email,
            password: account.password
        }
    );

    assert.equal(login.status, 200);
    assert.ok(login.cookie);

    cookie = login.cookie.split(";")[0];
});

after(async () => {
    try {
        if (server) {
            await new Promise(resolve => server.close(resolve));
        }

        await pool.execute(
            "DELETE FROM users WHERE email = ?",
            [account.email]
        );

    } finally {
        emailService.sendOTPEmail = originalSend;
        await pool.end();
    }
});


const newUsername = "updated_" + unique;
const newPassword = "UpdatedPassword@456";

let secondCookie;
let selectedSessionId;
let currentSessionId;
let userId;

test("Complete account management workflow", async (t) => {

    const [users] = await pool.execute(
        "SELECT id FROM users WHERE email = ?",
        [account.email]
    );

    assert.equal(users.length, 1);
    userId = users[0].id;

    await t.test("Reject unauthenticated account access", async () => {

        const result = await request(
            "GET", "/api/account/sessions"
        );

        assert.equal(result.status, 401);
    });

    await t.test("List active sessions", async () => {

        const result = await request(
            "GET",
            "/api/account/sessions",
            undefined,
            cookie
        );

        assert.equal(result.status, 200);
        assert.equal(result.body.sessions.length, 1);
        assert.equal(result.body.sessions[0].is_current, true);

        currentSessionId = result.body.sessions[0].session_id;
    });

    await t.test("Verify session metadata", async () => {

        const result = await request(
            "GET",
            "/api/account/sessions",
            undefined,
            cookie
        );

        assert.equal(result.status, 200);

        const session = result.body.sessions[0];

        assert.ok(session.user_agent);
        assert.ok(session.created_at);
        assert.ok(session.last_active_at);
        assert.ok(session.expires_at);
        assert.equal(session.token, undefined);
        assert.equal(session.password_hash, undefined);
    });

    await t.test("Update last-active timestamp", async () => {

        await pool.execute(
            `UPDATE user_sessions
             SET last_active_at =
                 UTC_TIMESTAMP() - INTERVAL 10 MINUTE
             WHERE id = ? AND user_id = ?`,
            [currentSessionId, userId]
        );

        const result = await request(
            "GET",
            "/api/account/sessions",
            undefined,
            cookie
        );

        assert.equal(result.status, 200);

        const [rows] = await pool.execute(
            `SELECT TIMESTAMPDIFF(
                SECOND,
                last_active_at,
                UTC_TIMESTAMP()
             ) AS age
             FROM user_sessions
             WHERE id = ? AND user_id = ?`,
            [currentSessionId, userId]
        );

        assert.ok(Number(rows[0].age) >= 0);
        assert.ok(Number(rows[0].age) < 10);
    });

    await t.test("Create second login session", async () => {

        const result = await request(
            "POST",
            "/api/auth/login",
            {
                identifier: account.email,
                password: account.password
            }
        );

        assert.equal(result.status, 200);
        assert.ok(result.cookie);

        secondCookie = result.cookie.split(";")[0];
    });

    await t.test("Identify current and other sessions", async () => {

        const result = await request(
            "GET",
            "/api/account/sessions",
            undefined,
            cookie
        );

        assert.equal(result.status, 200);
        assert.equal(result.body.sessions.length, 2);

        const current = result.body.sessions.find(
            session => session.is_current
        );

        const other = result.body.sessions.find(
            session => !session.is_current
        );

        assert.equal(current.session_id, currentSessionId);
        assert.ok(other);

        selectedSessionId = other.session_id;
    });

    await t.test("Reject invalid session identifier", async () => {

        const result = await request(
            "DELETE",
            "/api/account/sessions/invalid",
            undefined,
            cookie
        );

        assert.equal(result.status, 400);
    });

    await t.test("Reject unknown session", async () => {

        const unknownId = crypto.randomBytes(32).toString("hex");

        const result = await request(
            "DELETE",
            "/api/account/sessions/" + unknownId,
            undefined,
            cookie
        );

        assert.equal(result.status, 404);
    });

    await t.test("Revoke selected session", async () => {

        const result = await request(
            "DELETE",
            "/api/account/sessions/" + selectedSessionId,
            undefined,
            cookie
        );

        assert.equal(result.status, 200);
        assert.equal(result.body.login_required, false);
    });

    await t.test("Revoked session cannot access account", async () => {

        const result = await request(
            "GET",
            "/api/auth/me",
            undefined,
            secondCookie
        );

        assert.equal(result.status, 401);
    });

    await t.test("Reject invalid username", async () => {

        const result = await request(
            "PATCH",
            "/api/account/username",
            { username: "invalid username!" },
            cookie
        );

        assert.equal(result.status, 400);
    });

    await t.test("Change username successfully", async () => {

        const result = await request(
            "PATCH",
            "/api/account/username",
            { username: newUsername },
            cookie
        );

        assert.equal(result.status, 200);
        assert.equal(result.body.username, newUsername);
    });

    await t.test("Enforce username change cooldown", async () => {

        const result = await request(
            "PATCH",
            "/api/account/username",
            { username: "another_" + unique },
            cookie
        );

        assert.equal(result.status, 409);
    });

    await t.test("Username change persisted", async () => {

        const result = await request(
            "GET",
            "/api/profiles/me",
            undefined,
            cookie
        );

        assert.equal(result.status, 200);
        assert.equal(result.body.profile.username, newUsername);
    });

    await t.test("Reject incorrect current password", async () => {

        const result = await request(
            "PATCH",
            "/api/account/password",
            {
                current_password: "WrongPassword@123",
                new_password: newPassword,
                confirm_password: newPassword
            },
            cookie
        );

        assert.equal(result.status, 403);
    });

    await t.test("Reject weak new password", async () => {

        const result = await request(
            "PATCH",
            "/api/account/password",
            {
                current_password: account.password,
                new_password: "weak",
                confirm_password: "weak"
            },
            cookie
        );

        assert.equal(result.status, 400);
    });

    await t.test("Change password successfully", async () => {

        const result = await request(
            "PATCH",
            "/api/account/password",
            {
                current_password: account.password,
                new_password: newPassword,
                confirm_password: newPassword
            },
            cookie
        );

        assert.equal(result.status, 200);
        assert.equal(result.body.login_required, true);
    });

    await t.test("Password change revokes current session", async () => {

        const result = await request(
            "GET",
            "/api/auth/me",
            undefined,
            cookie
        );

        assert.equal(result.status, 401);
    });

    await t.test("Reject login using old password", async () => {

        const result = await request(
            "POST",
            "/api/auth/login",
            {
                identifier: account.email,
                password: account.password
            }
        );

        assert.equal(result.status, 401);
    });

    await t.test("Login using new username and password", async () => {

        const result = await request(
            "POST",
            "/api/auth/login",
            {
                identifier: newUsername,
                password: newPassword
            }
        );

        assert.equal(result.status, 200);
        assert.ok(result.cookie);

        cookie = result.cookie.split(";")[0];
    });

    await t.test("Protect staff accounts from deactivation", async () => {

        const model = require("../models/accountModel");

        try {
            await pool.execute(
                `UPDATE users
                 SET role_id = (
                    SELECT id FROM roles
                    WHERE name = 'moderator'
                 )
                 WHERE id = ?`,
                [userId]
            );

            const accountData = await model.getAccount(userId);

            const result = await model.deactivateAccount(
                userId,
                accountData.password_hash
            );

            assert.equal(result, false);

        } finally {

            await pool.execute(
                `UPDATE users
                 SET role_id = (
                    SELECT id FROM roles
                    WHERE name = 'user'
                 )
                 WHERE id = ?`,
                [userId]
            );
        }
    });

    await t.test("Deactivate account successfully", async () => {

        const result = await request(
            "POST",
            "/api/account/deactivate",
            { password: newPassword },
            cookie
        );

        assert.equal(result.status, 200);
        assert.equal(result.body.login_required, true);
    });

    await t.test("Deactivation revokes session", async () => {

        const result = await request(
            "GET",
            "/api/auth/me",
            undefined,
            cookie
        );

        assert.equal(result.status, 401);
    });

    await t.test("Reject login after deactivation", async () => {

        const result = await request(
            "POST",
            "/api/auth/login",
            {
                identifier: account.email,
                password: newPassword
            }
        );

        assert.equal(result.status, 403);
    });

    await t.test("Deactivation preserves account data", async () => {

        const [rows] = await pool.execute(
            `SELECT status, deactivated_at
             FROM users WHERE id = ?`,
            [userId]
        );

        assert.equal(rows.length, 1);
        assert.equal(rows[0].status, "deactivated");
        assert.ok(rows[0].deactivated_at);
    });

});
