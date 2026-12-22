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
    full_name: "Temporary Account Deletion Test User",
    username: "deletetest_" + unique,
    email: "deletetest_" + unique + "@example.com",
    password: "TestPassword@123",
    confirm_password: "TestPassword@123"
};

let server;
let baseURL;
let cookie;
let userId;

function latestOTP(purpose) {
    const item = capturedEmails.findLast(
        entry =>
            entry.email === account.email &&
            entry.purpose === purpose
    );

    assert.ok(item, "Expected simulated OTP: " + purpose);

    return item.otp;
}

function wrongOTP(otp) {
    return otp === "000000" ? "111111" : "000000";
}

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

async function login() {
    return request("POST", "/api/auth/login", {
        identifier: account.email,
        password: account.password
    });
}

async function getAccountStatus() {
    const [rows] = await pool.execute(
        `SELECT status, deactivated_at
         FROM users WHERE id = ?`,
        [userId]
    );

    return rows[0];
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

    const [rows] = await pool.execute(
        `SELECT id FROM users
         WHERE username = ? AND email = ?`,
        [account.username, account.email]
    );

    assert.equal(rows.length, 1);
    userId = rows[0].id;

    const verified = await request(
        "POST", "/api/auth/verify-email",
        {
            email: account.email,
            otp: latestOTP("email_verification")
        }
    );

    assert.equal(verified.status, 200);

    const loggedIn = await login();

    assert.equal(loggedIn.status, 200);
    assert.ok(loggedIn.cookie);

    cookie = loggedIn.cookie.split(";")[0];
});

after(async () => {
    try {
        if (server) {
            await new Promise(resolve => server.close(resolve));
        }

        if (userId) {
            await pool.execute(
                `DELETE FROM users
                 WHERE id = ?
                 AND username = ?
                 AND email = ?`,
                [userId, account.username, account.email]
            );
        }
    } finally {
        emailService.sendOTPEmail = originalSend;
        await pool.end();
    }
});

test("Account deletion and cancellation lifecycle", async t => {
    const base = "/api/account/deletion";


    let cancellationOTP;

    await t.test("Deletion requires authentication", async () => {
        const result = await request(
            "POST", base + "/request",
            { current_password: account.password }
        );

        assert.equal(result.status, 401);
    });

    await t.test("Missing password is rejected", async () => {
        const result = await request(
            "POST", base + "/request", {}, cookie
        );

        assert.equal(result.status, 400);
    });

    await t.test("Unexpected fields are rejected", async () => {
        const result = await request(
            "POST", base + "/request",
            {
                current_password: account.password,
                user_id: "999"
            },
            cookie
        );

        assert.equal(result.status, 400);
    });

    await t.test("Deletion request returns 503 without sending OTP", async () => {
        const count = capturedEmails.length;

        const result = await request(
            "POST", base + "/request",
            { current_password: account.password },
            cookie
        );

        assert.equal(result.status, 503);
        assert.equal(capturedEmails.length, count);
    });

    await t.test("Deletion verification returns 503", async () => {
        const result = await request(
            "POST", base + "/verify",
            {
                current_password: account.password,
                otp: "123456"
            },
            cookie
        );

        assert.equal(result.status, 503);
    });

    await t.test("Disabled deletion preserves account and session", async () => {
        const row = await getAccountStatus();
        assert.equal(row.status, "active");

        const [requests] = await pool.execute(
            "SELECT id FROM account_deletion_requests WHERE user_id = CAST(? AS UNSIGNED)",
            [userId]
        );

        assert.equal(requests.length, 0);

        const result = await request(
            "GET", "/api/auth/me", undefined, cookie
        );

        assert.equal(result.status, 200);
    });

    await t.test("Prepare existing scheduled deletion fixture", async () => {
        const deletion = require("../models/accountDeletionModel");

        const [users] = await pool.execute(
            "SELECT password_hash FROM users WHERE id = CAST(? AS UNSIGNED)",
            [userId]
        );

        const hash = users[0].password_hash;

        const created = await deletion.createDeletionRequest(
            userId, hash, account.email
        );

        assert.equal(created.status, "success");

        const verified = await deletion.verifyDeletionRequest(
            userId, hash, account.email, created.otp
        );

        assert.equal(verified.status, "success");
    });

    await t.test("Account is deactivated", async () => {
        const row = await getAccountStatus();

        assert.equal(row.status, "deactivated");
        assert.ok(row.deactivated_at);
    });

    await t.test("Deletion deadline is exactly seven days", async () => {
        const [rows] = await pool.execute(
            `SELECT TIMESTAMPDIFF(
                SECOND, scheduled_at, delete_after
             ) AS waiting_seconds
             FROM account_deletion_requests
             WHERE user_id = ?
             AND scheduled_at IS NOT NULL
             AND cancelled_at IS NULL`,
            [userId]
        );

        assert.equal(rows.length, 1);
        assert.equal(Number(rows[0].waiting_seconds), 604800);
    });

    await t.test("Previous login session is revoked", async () => {
        const result = await request(
            "GET", "/api/auth/me", undefined, cookie
        );

        assert.equal(result.status, 401);
    });

    await t.test("Deactivated account cannot log in", async () => {
        const result = await login();

        assert.equal(result.status, 403);
    });

    await t.test("Unknown cancellation account receives generic response", async () => {
        const result = await request(
            "POST", base + "/cancel/request",
            {
                email: "missing_" + unique + "@example.com",
                password: account.password
            }
        );

        assert.equal(result.status, 200);
    });

    await t.test("Wrong cancellation password sends no OTP", async () => {
        const count = capturedEmails.length;

        const result = await request(
            "POST", base + "/cancel/request",
            {
                email: account.email,
                password: "IncorrectPassword@123"
            }
        );

        assert.equal(result.status, 200);
        assert.equal(capturedEmails.length, count);
    });

    await t.test("Valid cancellation request sends OTP", async () => {
        const result = await request(
            "POST", base + "/cancel/request",
            {
                email: account.email,
                password: account.password
            }
        );

        assert.equal(result.status, 200);

        cancellationOTP =
            latestOTP("account_deletion_cancellation");

        assert.match(cancellationOTP, /^\d{6}$/);
        assert.equal(result.body.otp, undefined);
    });

    await t.test("Wrong cancellation OTP is rejected", async () => {
        const result = await request(
            "POST", base + "/cancel/verify",
            {
                email: account.email,
                password: account.password,
                otp: wrongOTP(cancellationOTP)
            }
        );

        assert.equal(result.status, 400);
    });

    await t.test("Correct cancellation OTP restores account", async () => {
        const result = await request(
            "POST", base + "/cancel/verify",
            {
                email: account.email,
                password: account.password,
                otp: cancellationOTP
            }
        );

        assert.equal(result.status, 200);
        assert.equal(result.body.login_required, true);
        assert.equal(result.body.account_status, "active");
    });

    await t.test("Account status is restored", async () => {
        const row = await getAccountStatus();

        assert.equal(row.status, "active");
        assert.equal(row.deactivated_at, null);
    });

    await t.test("Deletion request is marked cancelled", async () => {
        const [rows] = await pool.execute(
            `SELECT cancelled_at
             FROM account_deletion_requests
             WHERE user_id = ?
             AND scheduled_at IS NOT NULL`,
            [userId]
        );

        assert.equal(rows.length, 1);
        assert.ok(rows[0].cancelled_at);
    });

    await t.test("Cancellation OTP cannot be reused", async () => {
        const result = await request(
            "POST", base + "/cancel/verify",
            {
                email: account.email,
                password: account.password,
                otp: cancellationOTP
            }
        );

        assert.equal(result.status, 400);
    });

    await t.test("Old session remains revoked after restoration", async () => {
        const result = await request(
            "GET", "/api/auth/me", undefined, cookie
        );

        assert.equal(result.status, 401);
    });

    await t.test("Restored user can log in again", async () => {
        const result = await login();

        assert.equal(result.status, 200);
        assert.ok(result.cookie);
    });

    await t.test("User profile is preserved", async () => {
        const [rows] = await pool.execute(
            `SELECT id FROM profiles WHERE user_id = ?`,
            [userId]
        );

        assert.equal(rows.length, 1);
    });
});
