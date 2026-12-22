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
    full_name: "Temporary Account Verification Test User",
    username: "verifytest_" + unique,
    email: "verifytest_" + unique + "@example.com",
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
            "DELETE FROM users WHERE username = ?",
            [account.username]
        );

    } finally {
        emailService.sendOTPEmail = originalSend;
        await pool.end();
    }
});




const newEmail = "changed_" + unique + "@example.com";

const notifications = [];

const originalNotification =
    emailService.sendEmailChangeNotification;

emailService.sendEmailChangeNotification = async (email) => {
    const result = await originalNotification(email);
    notifications.push(email);
    return result;
};

after(() => {
    emailService.sendEmailChangeNotification =
        originalNotification;
});

const emailRequestPath =
    "/api/account/email-change/request";

const emailVerifyPath =
    "/api/account/email-change/verify";

const reactivateRequestPath =
    "/api/account/reactivation/request";

const reactivateVerifyPath =
    "/api/account/reactivation/verify";

let emailOTP;
let reactivationOTP;
let newCookie;
let userId;

function latestOTP(email, purpose) {
    const item = capturedEmails.findLast(
        entry => entry.email === email &&
                 entry.purpose === purpose
    );

    assert.ok(item, "Expected simulated OTP");

    return item.otp;
}

function incorrectOTP(otp) {
    return otp === "000000" ? "111111" : "000000";
}

test("Complete email change and reactivation workflow", async t => {

    await t.test("Reject unauthenticated email change", async () => {
        const result = await request(
            "POST", emailRequestPath,
            {
                current_password: account.password,
                new_email: newEmail
            }
        );

        assert.equal(result.status, 401);
    });

    await t.test("Reject invalid new email", async () => {
        const result = await request(
            "POST", emailRequestPath,
            {
                current_password: account.password,
                new_email: "invalid-email"
            },
            cookie
        );

        assert.equal(result.status, 400);
    });

    await t.test("Reject unauthorized request fields", async () => {
        const result = await request(
            "POST", emailRequestPath,
            {
                current_password: account.password,
                new_email: newEmail,
                role: "admin"
            },
            cookie
        );

        assert.equal(result.status, 400);
    });

    await t.test("Reject incorrect current password", async () => {
        const result = await request(
            "POST", emailRequestPath,
            {
                current_password: "WrongPassword@123",
                new_email: newEmail
            },
            cookie
        );

        assert.equal(result.status, 403);
    });

    await t.test("Reject unchanged email", async () => {
        const result = await request(
            "POST", emailRequestPath,
            {
                current_password: account.password,
                new_email: account.email
            },
            cookie
        );

        assert.equal(result.status, 400);
    });

    await t.test("Request password recovery before email change", async () => {
        const result = await request(
            "POST", "/api/auth/forgot-password",
            { email: account.email }
        );

        assert.equal(result.status, 200);

        latestOTP(account.email, "password_reset");

        const [rows] = await pool.execute(
            "SELECT id FROM users WHERE username = ?",
            [account.username]
        );

        assert.equal(rows.length, 1);
        userId = rows[0].id;
    });

    await t.test("Request email change OTP", async () => {
        const result = await request(
            "POST", emailRequestPath,
            {
                current_password: account.password,
                new_email: newEmail
            },
            cookie
        );

        assert.equal(result.status, 200);
        assert.equal(result.body.expires_in, 300);
        assert.equal(result.body.resend_after, 60);
        assert.equal("otp" in result.body, false);

        emailOTP = latestOTP(newEmail, "email_change");
    });

    await t.test("Enforce email change resend cooldown", async () => {
        const result = await request(
            "POST", emailRequestPath,
            {
                current_password: account.password,
                new_email: newEmail
            },
            cookie
        );

        assert.equal(result.status, 429);
    });

    await t.test("Reject incorrect email change OTP", async () => {
        const result = await request(
            "POST", emailVerifyPath,
            {
                current_password: account.password,
                otp: incorrectOTP(emailOTP)
            },
            cookie
        );

        assert.equal(result.status, 400);
    });

    await t.test("Reject email verification with wrong password", async () => {
        const result = await request(
            "POST", emailVerifyPath,
            {
                current_password: "WrongPassword@123",
                otp: emailOTP
            },
            cookie
        );

        assert.equal(result.status, 403);
    });

    await t.test("Change email successfully", async () => {
        const result = await request(
            "POST", emailVerifyPath,
            {
                current_password: account.password,
                otp: emailOTP
            },
            cookie
        );

        assert.equal(result.status, 200);
        assert.equal(result.body.email, newEmail);
        assert.equal(result.body.login_required, true);
        assert.equal(result.body.notification_sent, true);
    });

    await t.test("Notify the old email address", () => {
        assert.deepEqual(notifications, [account.email]);
    });

    await t.test("Email change persists in database", async () => {
        const [rows] = await pool.execute(
            "SELECT email FROM users WHERE id = ?",
            [userId]
        );

        assert.equal(rows[0].email, newEmail);
    });

    await t.test("Invalidate previous recovery requests", async () => {
        const [rows] = await pool.execute(
            `SELECT id FROM password_reset_tokens
             WHERE user_id = ?
             AND used_at IS NULL
             AND invalidated_at IS NULL`,
            [userId]
        );

        assert.equal(rows.length, 0);
    });

    await t.test("Revoke old login session", async () => {
        const result = await request(
            "GET", "/api/auth/me",
            undefined, cookie
        );

        assert.equal(result.status, 401);
    });

    await t.test("Reject login using old email", async () => {
        const result = await request(
            "POST", "/api/auth/login",
            {
                identifier: account.email,
                password: account.password
            }
        );

        assert.equal(result.status, 401);
    });

    await t.test("Login using updated email", async () => {
        const result = await request(
            "POST", "/api/auth/login",
            {
                identifier: newEmail,
                password: account.password
            }
        );

        assert.equal(result.status, 200);
        assert.ok(result.cookie);

        newCookie = result.cookie.split(";")[0];
    });

    await t.test("Reject email change OTP reuse", async () => {
        const result = await request(
            "POST", emailVerifyPath,
            {
                current_password: account.password,
                otp: emailOTP
            },
            newCookie
        );

        assert.equal(result.status, 400);
    });

    await t.test("Do not send reactivation OTP to active account", async () => {
        const count = capturedEmails.length;

        const result = await request(
            "POST", reactivateRequestPath,
            {
                email: newEmail,
                password: account.password
            }
        );

        assert.equal(result.status, 200);
        assert.equal(capturedEmails.length, count);
    });

    await t.test("Deactivate account", async () => {
        const result = await request(
            "POST", "/api/account/deactivate",
            { password: account.password },
            newCookie
        );

        assert.equal(result.status, 200);
    });

    await t.test("Reject login while deactivated", async () => {
        const result = await request(
            "POST", "/api/auth/login",
            {
                identifier: newEmail,
                password: account.password
            }
        );

        assert.equal(result.status, 403);
    });

    await t.test("Reject invalid reactivation request", async () => {
        const result = await request(
            "POST", reactivateRequestPath,
            { email: "invalid-email" }
        );

        assert.equal(result.status, 400);
    });

    await t.test("Use generic response for nonexistent account", async () => {
        const count = capturedEmails.length;

        const result = await request(
            "POST", reactivateRequestPath,
            {
                email: "missing_" + unique + "@example.com",
                password: account.password
            }
        );

        assert.equal(result.status, 200);
        assert.equal(capturedEmails.length, count);
    });

    await t.test("Do not send OTP for incorrect password", async () => {
        const count = capturedEmails.length;

        const result = await request(
            "POST", reactivateRequestPath,
            {
                email: newEmail,
                password: "WrongPassword@123"
            }
        );

        assert.equal(result.status, 200);
        assert.equal(capturedEmails.length, count);
    });

    await t.test("Request reactivation OTP", async () => {
        const result = await request(
            "POST", reactivateRequestPath,
            {
                email: newEmail,
                password: account.password
            }
        );

        assert.equal(result.status, 200);
        assert.equal("otp" in result.body, false);

        reactivationOTP = latestOTP(
            newEmail, "account_reactivation"
        );
    });

    await t.test("Enforce reactivation resend cooldown", async () => {
        const count = capturedEmails.length;

        const result = await request(
            "POST", reactivateRequestPath,
            {
                email: newEmail,
                password: account.password
            }
        );

        assert.equal(result.status, 200);
        assert.equal(capturedEmails.length, count);
    });

    await t.test("Reject incorrect reactivation OTP", async () => {
        const result = await request(
            "POST", reactivateVerifyPath,
            {
                email: newEmail,
                password: account.password,
                otp: incorrectOTP(reactivationOTP)
            }
        );

        assert.equal(result.status, 400);
    });

    await t.test("Reject reactivation with incorrect password", async () => {
        const result = await request(
            "POST", reactivateVerifyPath,
            {
                email: newEmail,
                password: "WrongPassword@123",
                otp: reactivationOTP
            }
        );

        assert.equal(result.status, 400);
    });

    await t.test("Reactivate account successfully", async () => {
        const result = await request(
            "POST", reactivateVerifyPath,
            {
                email: newEmail,
                password: account.password,
                otp: reactivationOTP
            }
        );

        assert.equal(result.status, 200);
        assert.equal(result.body.login_required, true);
    });

    await t.test("Restore active account status", async () => {
        const [rows] = await pool.execute(
            `SELECT status, deactivated_at
             FROM users WHERE id = ?`,
            [userId]
        );

        assert.equal(rows[0].status, "active");
        assert.equal(rows[0].deactivated_at, null);
    });

    await t.test("Reject reactivation OTP reuse", async () => {
        const result = await request(
            "POST", reactivateVerifyPath,
            {
                email: newEmail,
                password: account.password,
                otp: reactivationOTP
            }
        );

        assert.equal(result.status, 400);
    });

    await t.test("Preserve existing profile", async () => {
        const [rows] = await pool.execute(
            "SELECT id FROM profiles WHERE user_id = ?",
            [userId]
        );

        assert.equal(rows.length, 1);
    });

    await t.test("Login successfully after reactivation", async () => {
        const result = await request(
            "POST", "/api/auth/login",
            {
                identifier: newEmail,
                password: account.password
            }
        );

        assert.equal(result.status, 200);
        assert.ok(result.cookie);
    });
});
