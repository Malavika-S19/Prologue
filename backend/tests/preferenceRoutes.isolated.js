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
    full_name: "Temporary Preference Test User",
    username: "preftest_" + unique,
    email: "preftest_" + unique + "@example.com",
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

test("Complete preference API workflow", async (t) => {

    await t.test("Get available interest options", async () => {
        const result = await request(
            "GET", "/api/preferences/options"
        );

        assert.equal(result.status, 200);
        assert.equal(result.body.interests.length, 7);

        assert.ok(
            result.body.interests.some(
                item => item.value === "reading"
            )
        );
    });

    await t.test("Reject unauthenticated preferences access", async () => {
        const result = await request(
            "GET", "/api/preferences/me"
        );

        assert.equal(result.status, 401);
    });

    await t.test("New user has empty preferences", async () => {
        const result = await request(
            "GET", "/api/preferences/me",
            undefined, cookie
        );

        assert.equal(result.status, 200);
        assert.deepEqual(result.body.interests, []);
        assert.equal(result.body.onboarding_completed, false);
    });

    await t.test("Check initial onboarding status", async () => {
        const result = await request(
            "GET", "/api/preferences/onboarding",
            undefined, cookie
        );

        assert.equal(result.status, 200);
        assert.equal(result.body.onboarding_completed, false);
    });

    await t.test("Save selected interests", async () => {
        const result = await request(
            "PUT", "/api/preferences/me",
            { interests: ["reading", "poetry"] },
            cookie
        );

        assert.equal(result.status, 200);
        assert.deepEqual(
            [...result.body.interests].sort(),
            ["poetry", "reading"]
        );
        assert.equal(result.body.onboarding_completed, false);
    });

    await t.test("Reject invalid interest", async () => {
        const result = await request(
            "PUT", "/api/preferences/me",
            { interests: ["invalid_interest"] },
            cookie
        );

        assert.equal(result.status, 400);
    });

    await t.test("Reject invalid interests data type", async () => {
        const result = await request(
            "PUT", "/api/preferences/me",
            { interests: "reading" },
            cookie
        );

        assert.equal(result.status, 400);
    });

    await t.test("Reject unauthorized fields", async () => {
        const result = await request(
            "PUT", "/api/preferences/me",
            {
                interests: ["reading"],
                user_id: "1"
            },
            cookie
        );

        assert.equal(result.status, 400);
    });

    await t.test("Remove duplicate interests", async () => {
        const result = await request(
            "PUT", "/api/preferences/me",
            { interests: ["reading", "reading", "poetry"] },
            cookie
        );

        assert.equal(result.status, 200);
        assert.deepEqual(
            [...result.body.interests].sort(),
            ["poetry", "reading"]
        );
    });

    await t.test("Skip onboarding and preserve interests", async () => {
        const result = await request(
            "POST", "/api/preferences/onboarding/skip",
            {}, cookie
        );

        assert.equal(result.status, 200);
        assert.equal(result.body.onboarding_completed, true);
        assert.deepEqual(
            [...result.body.interests].sort(),
            ["poetry", "reading"]
        );
    });

    await t.test("Complete onboarding with selected interests", async () => {
        const result = await request(
            "POST", "/api/preferences/onboarding/complete",
            {
                interests: [
                    "creative_writing",
                    "ai_stories"
                ]
            },
            cookie
        );

        assert.equal(result.status, 200);
        assert.equal(result.body.onboarding_completed, true);
        assert.deepEqual(
            [...result.body.interests].sort(),
            ["ai_stories", "creative_writing"]
        );
    });

    await t.test("Verify preferences persisted", async () => {
        const result = await request(
            "GET", "/api/preferences/me",
            undefined, cookie
        );

        assert.equal(result.status, 200);
        assert.deepEqual(
            [...result.body.interests].sort(),
            ["ai_stories", "creative_writing"]
        );
        assert.equal(result.body.onboarding_completed, true);
    });

    await t.test("Clear all selected interests", async () => {
        const result = await request(
            "PUT", "/api/preferences/me",
            { interests: [] },
            cookie
        );

        assert.equal(result.status, 200);
        assert.deepEqual(result.body.interests, []);
        assert.equal(result.body.onboarding_completed, true);
    });

    await t.test("Complete onboarding with empty interests", async () => {
        const result = await request(
            "POST", "/api/preferences/onboarding/complete",
            { interests: [] },
            cookie
        );

        assert.equal(result.status, 200);
        assert.equal(result.body.onboarding_completed, true);
        assert.deepEqual(result.body.interests, []);
    });

    await t.test("Verify final onboarding status", async () => {
        const result = await request(
            "GET", "/api/preferences/onboarding",
            undefined, cookie
        );

        assert.equal(result.status, 200);
        assert.equal(result.body.onboarding_completed, true);
    });

});
