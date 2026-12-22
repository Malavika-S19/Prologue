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
    full_name: "Temporary Profile Test User",
    username: "profiletest_" + unique,
    email: "profiletest_" + unique + "@example.com",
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

test("Complete profile API workflow", async (t) => {

    await t.test("View own profile", async () => {
        const result = await request(
            "GET", "/api/profiles/me", undefined, cookie
        );

        assert.equal(result.status, 200);
        assert.equal(result.body.profile.username, account.username);
        assert.equal(result.body.profile.email, account.email);
        assert.equal(result.body.profile.password_hash, undefined);
    });

    await t.test("Reject unauthenticated profile access", async () => {
        const result = await request(
            "GET", "/api/profiles/me"
        );

        assert.equal(result.status, 401);
    });

    await t.test("Update profile information", async () => {
        const result = await request(
            "PATCH", "/api/profiles/me",
            {
                full_name: "Updated Test User",
                display_name: "Test Writer",
                bio: "I enjoy reading and creative writing.",
                website_url: "https://example.com"
            },
            cookie
        );

        assert.equal(result.status, 200);
        assert.equal(result.body.profile.full_name, "Updated Test User");
        assert.equal(result.body.profile.display_name, "Test Writer");
        assert.equal(
            result.body.profile.bio,
            "I enjoy reading and creative writing."
        );
        assert.equal(
            result.body.profile.website_url,
            "https://example.com/"
        );
    });

    await t.test("Reject invalid display name", async () => {
        const result = await request(
            "PATCH", "/api/profiles/me",
            { display_name: "A" },
            cookie
        );

        assert.equal(result.status, 400);
    });

    await t.test("Reject oversized biography", async () => {
        const result = await request(
            "PATCH", "/api/profiles/me",
            { bio: "a".repeat(1001) },
            cookie
        );

        assert.equal(result.status, 400);
    });

    await t.test("Reject unsafe website URL", async () => {
        const result = await request(
            "PATCH", "/api/profiles/me",
            { website_url: "javascript:alert(1)" },
            cookie
        );

        assert.equal(result.status, 400);
    });

    await t.test("Reject unauthorized profile fields", async () => {
        const result = await request(
            "PATCH", "/api/profiles/me",
            {
                role: "admin",
                password: "UnauthorizedChange@123"
            },
            cookie
        );

        assert.equal(result.status, 400);
    });

    await t.test("View public profile", async () => {
        const result = await request(
            "GET", "/api/profiles/" + account.username
        );

        assert.equal(result.status, 200);
        assert.equal(result.body.profile.display_name, "Test Writer");
        assert.equal(result.body.profile.is_public, true);
    });

    await t.test("Public profile excludes private credentials", async () => {
        const result = await request(
            "GET", "/api/profiles/" + account.username
        );

        assert.equal(result.status, 200);
        assert.equal(result.body.profile.email, undefined);
        assert.equal(result.body.profile.password, undefined);
        assert.equal(result.body.profile.password_hash, undefined);
        assert.equal(result.body.profile.full_name, undefined);
        assert.equal(
            result.body.profile.profile_picture_public_id,
            undefined
        );
    });

    await t.test("Update individual privacy settings", async () => {
        const result = await request(
            "PATCH", "/api/profiles/me/privacy",
            {
                show_reading_activity: true,
                show_writing_activity: false,
                show_interests: true
            },
            cookie
        );

        assert.equal(result.status, 200);
        assert.equal(result.body.profile.show_reading_activity, true);
        assert.equal(result.body.profile.show_writing_activity, false);
        assert.equal(result.body.profile.show_interests, true);
    });

    await t.test("Reject invalid privacy values", async () => {
        const result = await request(
            "PATCH", "/api/profiles/me/privacy",
            { is_public: "false" },
            cookie
        );

        assert.equal(result.status, 400);
    });

    await t.test("Private profile is unavailable publicly", async () => {
        const updated = await request(
            "PATCH", "/api/profiles/me/privacy",
            { is_public: false },
            cookie
        );

        assert.equal(updated.status, 200);

        const result = await request(
            "GET", "/api/profiles/" + account.username
        );

        assert.equal(result.status, 404);
    });

    await t.test("Owner can access private profile", async () => {
        const result = await request(
            "GET", "/api/profiles/me", undefined, cookie
        );

        assert.equal(result.status, 200);
        assert.equal(result.body.profile.is_public, false);
    });

    await t.test("Restore public profile visibility", async () => {
        const updated = await request(
            "PATCH", "/api/profiles/me/privacy",
            { is_public: true },
            cookie
        );

        assert.equal(updated.status, 200);

        const result = await request(
            "GET", "/api/profiles/" + account.username
        );

        assert.equal(result.status, 200);
    });

    await t.test("Nonexistent profile returns 404", async () => {
        const result = await request(
            "GET", "/api/profiles/missing_" + unique
        );

        assert.equal(result.status, 404);
    });

});
