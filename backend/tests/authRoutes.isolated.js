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
    full_name: "Temporary API Test User",
    username: "apitest_" + unique,
    email: "apitest_" + unique + "@example.com",
    password: "TestPassword@123",
    confirm_password: "TestPassword@123"
};

const newPassword = "NewTestPassword@456";

let server;
let baseURL;
let cookie;
let secondCookie;
let resetToken;

before(async () => {
    server = app.listen(0, "127.0.0.1");

    await new Promise((resolve, reject) => {
        server.once("listening", resolve);
        server.once("error", reject);
    });

    baseURL =
        "http://127.0.0.1:" + server.address().port;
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

const request = async (
    method,
    path,
    body,
    sessionCookie,
    origin = process.env.FRONTEND_URL
) => {
    const headers = {
        "Content-Type": "application/json"
    };

    if (origin) headers.Origin = origin;
    if (sessionCookie) headers.Cookie = sessionCookie;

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
};

const getOTP = (purpose) => {
    const email = capturedEmails
        .filter(item =>
            item.email === account.email &&
            item.purpose === purpose
        )
        .at(-1);

    assert.ok(email, "Expected simulated OTP email");

    return email.otp;
};

test("Complete authentication API workflow", async (t) => {

    await t.test("Health endpoint", async () => {
        const result = await request("GET", "/api/health");

        assert.equal(result.status, 200);
        assert.equal(result.body.database, "connected");
    });

    await t.test("Reject unauthorized request origin", async () => {
        const result = await request(
            "POST",
            "/api/auth/register",
            account,
            null,
            "https://invalid.example"
        );

        assert.equal(result.status, 403);
    });

    await t.test("Reject invalid registration", async () => {
        const result = await request(
            "POST",
            "/api/auth/register",
            { ...account, email: "invalid" }
        );

        assert.equal(result.status, 400);
    });

    await t.test("Register account and prevent role injection", async () => {
        const result = await request(
            "POST",
            "/api/auth/register",
            { ...account, role: "admin" }
        );

        assert.equal(result.status, 201);
        assert.equal(result.body.user.role, "user");
        assert.equal(result.body.email_sent, true);
        assert.equal(result.body.verification_required, true);
        assert.equal(result.body.user.password_hash, undefined);
        assert.equal(result.body.otp, undefined);

        assert.match(getOTP("email_verification"), /^\d{6}$/);
    });

    await t.test("Reject duplicate registration", async () => {
        const result = await request(
            "POST",
            "/api/auth/register",
            account
        );

        assert.equal(result.status, 409);
    });

    await t.test("Reject login before verification", async () => {
        const result = await request(
            "POST",
            "/api/auth/login",
            {
                identifier: account.email,
                password: account.password
            }
        );

        assert.equal(result.status, 403);
        assert.equal(result.body.verification_required, true);
    });

    await t.test("Enforce OTP resend cooldown", async () => {
        const count = capturedEmails.length;

        const result = await request(
            "POST",
            "/api/auth/resend-otp",
            { email: account.email }
        );

        assert.equal(result.status, 200);
        assert.equal(capturedEmails.length, count);
    });

    await t.test("Reject incorrect verification OTP", async () => {
        const correct = getOTP("email_verification");
        const incorrect = correct === "000000"
            ? "111111"
            : "000000";

        const result = await request(
            "POST",
            "/api/auth/verify-email",
            {
                email: account.email,
                otp: incorrect
            }
        );

        assert.equal(result.status, 400);
    });

    await t.test("Verify correct email OTP", async () => {
        const result = await request(
            "POST",
            "/api/auth/verify-email",
            {
                email: account.email,
                otp: getOTP("email_verification")
            }
        );

        assert.equal(result.status, 200);
    });

    await t.test("Reject verification OTP reuse", async () => {
        const result = await request(
            "POST",
            "/api/auth/verify-email",
            {
                email: account.email,
                otp: getOTP("email_verification")
            }
        );

        assert.equal(result.status, 400);
    });

    await t.test("Reject incorrect password", async () => {
        const result = await request(
            "POST",
            "/api/auth/login",
            {
                identifier: account.email,
                password: "WrongPassword@123"
            }
        );

        assert.equal(result.status, 401);
    });

    await t.test("Login with email and receive HttpOnly cookie", async () => {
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
        assert.match(result.cookie, /HttpOnly/i);
        assert.match(result.cookie, /SameSite=Lax/i);
        assert.equal(result.body.token, undefined);
        assert.equal(result.body.user.password_hash, undefined);

        cookie = result.cookie.split(";")[0];
    });

    await t.test("Access authenticated user profile", async () => {
        const result = await request(
            "GET",
            "/api/auth/me",
            undefined,
            cookie
        );

        assert.equal(result.status, 200);
        assert.equal(result.body.user.email, account.email);
        assert.equal(result.body.user.role, "user");
    });

    await t.test("Reject unauthenticated access", async () => {
        const result = await request(
            "GET",
            "/api/auth/me"
        );

        assert.equal(result.status, 401);
    });

    await t.test("Login with username", async () => {
        const result = await request(
            "POST",
            "/api/auth/login",
            {
                identifier: account.username,
                password: account.password
            }
        );

        assert.equal(result.status, 200);

        secondCookie = result.cookie.split(";")[0];
    });

    await t.test("Logout revokes only current session", async () => {
        const result = await request(
            "POST",
            "/api/auth/logout",
            {},
            cookie
        );

        assert.equal(result.status, 200);

        const revoked = await request(
            "GET", "/api/auth/me", undefined, cookie
        );

        const active = await request(
            "GET", "/api/auth/me", undefined, secondCookie
        );

        assert.equal(revoked.status, 401);
        assert.equal(active.status, 200);
    });

    await t.test("Request password recovery OTP", async () => {
        const result = await request(
            "POST",
            "/api/auth/forgot-password",
            { email: account.email }
        );

        assert.equal(result.status, 200);
        assert.equal(result.body.otp, undefined);
        assert.match(getOTP("password_reset"), /^\d{6}$/);
    });

    await t.test("Verify recovery OTP", async () => {
        const result = await request(
            "POST",
            "/api/auth/verify-reset-otp",
            {
                email: account.email,
                otp: getOTP("password_reset")
            }
        );

        assert.equal(result.status, 200);
        assert.match(result.body.reset_token, /^[a-f0-9]{64}$/);

        resetToken = result.body.reset_token;
    });

    await t.test("Reset password successfully", async () => {
        const result = await request(
            "POST",
            "/api/auth/reset-password",
            {
                reset_token: resetToken,
                password: newPassword,
                confirm_password: newPassword
            }
        );

        assert.equal(result.status, 200);
    });

    await t.test("Reject password reset token reuse", async () => {
        const result = await request(
            "POST",
            "/api/auth/reset-password",
            {
                reset_token: resetToken,
                password: newPassword,
                confirm_password: newPassword
            }
        );

        assert.equal(result.status, 400);
    });

    await t.test("Password reset revokes existing sessions", async () => {
        const result = await request(
            "GET",
            "/api/auth/me",
            undefined,
            secondCookie
        );

        assert.equal(result.status, 401);
    });

    await t.test("Reject old password", async () => {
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

    await t.test("Accept new password", async () => {
        const result = await request(
            "POST",
            "/api/auth/login",
            {
                identifier: account.email,
                password: newPassword
            }
        );

        assert.equal(result.status, 200);
        cookie = result.cookie.split(";")[0];
    });

    await t.test("Logout from all devices", async () => {
        const login = await request(
            "POST",
            "/api/auth/login",
            {
                identifier: account.email,
                password: newPassword
            }
        );

        assert.equal(login.status, 200);
        secondCookie = login.cookie.split(";")[0];

        const result = await request(
            "POST",
            "/api/auth/logout-all",
            {},
            cookie
        );

        assert.equal(result.status, 200);

        for (const session of [cookie, secondCookie]) {
            const access = await request(
                "GET",
                "/api/auth/me",
                undefined,
                session
            );

            assert.equal(access.status, 401);
        }
    });
});
