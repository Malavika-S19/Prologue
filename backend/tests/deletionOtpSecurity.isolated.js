const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

if (
    process.env.NODE_ENV !== "test" ||
    process.env.DB_NAME !== "prologue_test_db" ||
    process.env.DB_USER !== "prologue_test_app" ||
    process.env.DB_HOST !== "localhost" ||
    !process.env.DB_PASSWORD
) {
    throw new Error("Unsafe test environment");
}

process.env.ENABLE_ACCOUNT_CLEANUP = "false";
process.env.ENABLE_PERMANENT_DELETION = "false";
process.env.ENABLE_MEDIA_CLEANUP = "false";
process.env.EMAIL_MODE = "test";

const pool = require("../config/db");
const account = require("../models/accountModel");
const reset = require("../models/passwordResetModel");
const emailChange = require("../models/emailChangeModel");
const reactivation = require("../models/reactivationModel");

const fixtures = [];
let safeConnection = false;

const oldHash = "test-password-hash-original";
const newHash = "test-password-hash-updated";

test.before(async () => {
    const [rows] = await pool.query(
        "SELECT DATABASE() AS db, CURRENT_USER() AS account"
    );

    assert.equal(rows[0].db, "prologue_test_db");

    assert.equal(
        rows[0].account,
        "prologue_test_app@localhost"
    );

    safeConnection = true;
});

async function createFixture(status = "active") {
    const username =
        "otpsec_" + crypto.randomBytes(8).toString("hex");

    const email = username + "@example.invalid";

    const [result] = await pool.execute(
        `INSERT INTO users
         (role_id, full_name, username, email,
          password_hash, email_verified_at, status,
          deactivated_at)
         SELECT id, 'Temporary Security User', ?, ?,
                ?, UTC_TIMESTAMP(), ?,
                CASE WHEN ? = 'deactivated'
                     THEN UTC_TIMESTAMP()
                     ELSE NULL END
         FROM roles WHERE name = 'user'`,
        [username, email, oldHash, status, status]
    );

    assert.equal(result.affectedRows, 1);

    const userId = String(result.insertId);

    fixtures.push({ userId, username });

    await pool.execute(
        `INSERT INTO profiles (user_id, display_name)
         VALUES (?, 'Temporary Security User')`,
        [userId]
    );

    const [request] = await pool.execute(
        `INSERT INTO account_deletion_requests
         (user_id, otp_hash, expires_at)
         VALUES (?, ?, UTC_TIMESTAMP() + INTERVAL 5 MINUTE)`,
        [userId, "a".repeat(64)]
    );

    return {
        userId,
        username,
        email,
        requestId: String(request.insertId)
    };
}

async function assertInvalidated(fixture) {
    const [rows] = await pool.execute(
        `SELECT invalidated_at, verified_at, scheduled_at
         FROM account_deletion_requests
         WHERE id = ? AND user_id = ?`,
        [fixture.requestId, fixture.userId]
    );

    assert.equal(rows.length, 1);
    assert.ok(rows[0].invalidated_at);
    assert.equal(rows[0].verified_at, null);
    assert.equal(rows[0].scheduled_at, null);
}

test("Password change invalidates pending deletion OTP", async () => {
    const fixture = await createFixture();

    const result = await account.changePassword(
        fixture.userId,
        oldHash,
        newHash
    );

    assert.equal(result, true);

    await assertInvalidated(fixture);
});

test("Password reset invalidates pending deletion OTP", async () => {
    const fixture = await createFixture();

    const request = await reset.createPasswordReset(
        fixture.userId,
        fixture.email
    );

    assert.equal(request.success, true);

    const token = await reset.verifyResetOTP(
        fixture.userId,
        request.otp,
        fixture.email
    );

    assert.ok(token);

    const result = await reset.resetPassword(
        token,
        newHash
    );

    assert.equal(result, true);

    await assertInvalidated(fixture);
});

test("Email change invalidates pending deletion OTP", async () => {
    const fixture = await createFixture();

    const newEmail =
        fixture.username + "_new@example.invalid";

    const request = await emailChange.createEmailChange(
        fixture.userId,
        oldHash,
        newEmail
    );

    assert.equal(request.status, "success");

    const result = await emailChange.verifyEmailChange(
        fixture.userId,
        oldHash,
        request.otp
    );

    assert.equal(result.status, "success");

    await assertInvalidated(fixture);
});

test("Deactivation invalidates pending deletion OTP", async () => {
    const fixture = await createFixture();

    const result = await account.deactivateAccount(
        fixture.userId,
        oldHash
    );

    assert.equal(result, true);

    await assertInvalidated(fixture);
});

test("Reactivation invalidates pending deletion OTP", async () => {
    const fixture = await createFixture("deactivated");

    const request = await reactivation.createReactivation(
        fixture.userId,
        oldHash,
        fixture.email
    );

    assert.equal(request.status, "success");

    const result = await reactivation.verifyReactivation(
        fixture.userId,
        oldHash,
        request.otp,
        fixture.email
    );

    assert.equal(result.status, "success");

    await assertInvalidated(fixture);
});

test.after(async () => {
    try {
        if (safeConnection) {
            for (const fixture of fixtures) {
                await pool.execute(
                    "DELETE FROM users WHERE id = ? AND username = ?",
                    [fixture.userId, fixture.username]
                );
            }
        }
    } finally {
        await pool.end();
    }
});
