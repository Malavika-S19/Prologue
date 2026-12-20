const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const bcrypt = require("bcryptjs");

require("dotenv").config({
    path: require("path").resolve(__dirname, "../.env"),
    quiet: true
});

if (
    process.env.NODE_ENV === "production" ||
    process.env.DB_HOST !== "localhost" ||
    process.env.DB_NAME !== "prologue_db"
) {
    throw new Error("Tests require the local development database.");
}

process.env.NODE_ENV = "test";
process.env.EMAIL_MODE = "test";
process.env.ENABLE_ACCOUNT_CLEANUP = "false";

const pool = require("../config/db");
const userModel = require("../models/userModel");
const verification = require("../models/emailVerificationModel");
const sessions = require("../models/sessionModel");
const { hashToken } = require("../utils/tokenUtils");
const { csrfProtection } = require("../middleware/csrfMiddleware");

const testEmails = [];

const createTestUser = async () => {
    const unique = crypto.randomBytes(8).toString("hex");
    const email = "securitytest_" + unique + "@example.com";

    testEmails.push(email);

    const passwordHash = await bcrypt.hash(
        "SecurityTest@123", 12
    );

    const user = await userModel.createUser({
        full_name: "Temporary Security Test",
        username: "sectest_" + unique,
        email,
        password_hash: passwordHash
    });

    return { ...user, passwordHash };
};

const createVerifiedUser = async () => {
    const user = await createTestUser();

    const result = await verification.createVerification(
        user.id
    );

    assert.equal(result.success, true);

    assert.equal(
        await verification.verifyEmail(user.id, result.otp),
        true
    );

    return user;
};

after(async () => {
    try {
        for (const email of testEmails) {
            await pool.execute(
                "DELETE FROM users WHERE email = ?",
                [email]
            );
        }
    } finally {
        await pool.end();
    }
});

test("Reject expired verification OTP", async () => {
    const user = await createTestUser();

    const result = await verification.createVerification(
        user.id
    );

    assert.equal(result.success, true);

    await pool.execute(
        `UPDATE email_verifications
         SET expires_at = UTC_TIMESTAMP() - INTERVAL 1 MINUTE
         WHERE user_id = ?`,
        [user.id]
    );

    assert.equal(
        await verification.verifyEmail(user.id, result.otp),
        false
    );
});

test("Block OTP after five incorrect attempts", async () => {
    const user = await createTestUser();

    const result = await verification.createVerification(
        user.id
    );

    assert.equal(result.success, true);

    const wrongOTP = result.otp === "000000"
        ? "111111"
        : "000000";

    for (let i = 0; i < 5; i++) {
        assert.equal(
            await verification.verifyEmail(user.id, wrongOTP),
            false
        );
    }

    assert.equal(
        await verification.verifyEmail(user.id, result.otp),
        false
    );

    const [rows] = await pool.execute(
        `SELECT attempts FROM email_verifications
         WHERE user_id = ?`,
        [user.id]
    );

    assert.equal(Number(rows[0].attempts), 5);
});

test("Concurrent OTP verification succeeds only once", async () => {
    const user = await createTestUser();

    const result = await verification.createVerification(
        user.id
    );

    assert.equal(result.success, true);

    const outcomes = await Promise.all([
        verification.verifyEmail(user.id, result.otp),
        verification.verifyEmail(user.id, result.otp)
    ]);

    assert.equal(
        outcomes.filter(value => value === true).length,
        1
    );
});

test("Reject expired login session", async () => {
    const user = await createVerifiedUser();

    const sessionId = await sessions.createSession(
        user.id, user.passwordHash
    );

    assert.ok(sessionId);

    await pool.execute(
        `UPDATE user_sessions
         SET expires_at = UTC_TIMESTAMP() - INTERVAL 1 MINUTE
         WHERE id = ? AND user_id = ?`,
        [hashToken(sessionId), user.id]
    );

    assert.equal(
        await sessions.findActiveSession(sessionId, user.id),
        null
    );
});

test("Suspended account cannot access protected features", async () => {
    const user = await createVerifiedUser();

    const sessionId = await sessions.createSession(
        user.id, user.passwordHash
    );

    assert.ok(sessionId);

    await pool.execute(
        "UPDATE users SET status = 'suspended' WHERE id = ?",
        [user.id]
    );

    assert.equal(
        await sessions.findActiveSession(sessionId, user.id),
        null
    );

    assert.equal(
        await sessions.createSession(user.id, user.passwordHash),
        null
    );
});

test("Reject unsafe requests without Origin header", () => {
    const req = {
        method: "POST",
        get: () => undefined
    };

    let statusCode;
    let nextCalled = false;

    const res = {
        status(code) {
            statusCode = code;
            return this;
        },
        json(body) {
            return body;
        }
    };

    csrfProtection(req, res, () => {
        nextCalled = true;
    });

    assert.equal(statusCode, 403);
    assert.equal(nextCalled, false);
});
