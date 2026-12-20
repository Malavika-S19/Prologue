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
    throw new Error("Unsafe test environment.");
}

process.env.ENABLE_ACCOUNT_CLEANUP = "false";
process.env.ENABLE_PERMANENT_DELETION = "false";
process.env.ENABLE_MEDIA_CLEANUP = "false";
process.env.EMAIL_MODE = "test";

const pool = require("../config/db");

const {
    permanentlyDeleteAccount
} = require("../models/permanentDeletionTransactionModel");

let fixture;
let safeConnection = false;

test.before(async () => {
    const [identity] = await pool.query(
        "SELECT DATABASE() AS db, CURRENT_USER() AS account"
    );

    assert.equal(identity[0].db, "prologue_test_db");
    assert.equal(
        identity[0].account,
        "prologue_test_app@localhost"
    );

    safeConnection = true;

    const [tables] = await pool.query(`
        SELECT TABLE_NAME
        FROM information_schema.TABLES
        WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_TYPE = 'BASE TABLE'
    `);

    assert.equal(tables.length, 34);

    const username =
        "schemaguard_" + crypto.randomBytes(8).toString("hex");

    const email = username + "@example.invalid";

    const [user] = await pool.execute(`
        INSERT INTO users
        (role_id, full_name, username, email,
         password_hash, email_verified_at, status)
        VALUES (
            (SELECT id FROM roles WHERE name = 'user'),
            ?, ?, ?, ?, UTC_TIMESTAMP(), 'deactivated'
        )
    `, [
        "Temporary Schema Guard Test",
        username,
        email,
        "unused-test-password-hash"
    ]);

    fixture = {
        userId: String(user.insertId),
        username,
        email
    };

    await pool.execute(`
        INSERT INTO profiles (user_id, display_name)
        VALUES (?, ?)
    `, [fixture.userId, "Schema Guard Test"]);

    const [request] = await pool.execute(`
        INSERT INTO account_deletion_requests
        (user_id, otp_hash, expires_at, verified_at,
         scheduled_at, delete_after)
        VALUES (
            ?, ?,
            UTC_TIMESTAMP() - INTERVAL 1 DAY,
            UTC_TIMESTAMP() - INTERVAL 8 DAY,
            UTC_TIMESTAMP() - INTERVAL 8 DAY,
            UTC_TIMESTAMP() - INTERVAL 1 DAY
        )
    `, [fixture.userId, "a".repeat(64)]);

    fixture.requestId = String(request.insertId);
});

test("Correct isolated database identity", async () => {
    assert.equal(safeConnection, true);
});

test("Expanded schema contains 34 tables", async () => {
    const [rows] = await pool.query(`
        SELECT COUNT(*) AS total
        FROM information_schema.TABLES
        WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_TYPE = 'BASE TABLE'
    `);

    assert.equal(Number(rows[0].total), 34);
});

test("Permanent deletion remains disabled", async () => {
    process.env.ENABLE_PERMANENT_DELETION = "false";

    const result = await permanentlyDeleteAccount(
        fixture.userId,
        fixture.requestId
    );

    assert.equal(result.status, "disabled");
});

test("Expanded schema blocks permanent deletion", async () => {
    process.env.ENABLE_PERMANENT_DELETION = "true";

    try {
        const result = await permanentlyDeleteAccount(
            fixture.userId,
            fixture.requestId
        );

        assert.equal(result.status, "schema_review_required");
    } finally {
        process.env.ENABLE_PERMANENT_DELETION = "false";
    }
});

test("User, profile and deletion request remain intact", async () => {
    const [users] = await pool.execute(
        "SELECT id FROM users WHERE id = ?",
        [fixture.userId]
    );

    const [profiles] = await pool.execute(
        "SELECT id FROM profiles WHERE user_id = ?",
        [fixture.userId]
    );

    const [requests] = await pool.execute(
        "SELECT id FROM account_deletion_requests WHERE id = ? AND user_id = ?",
        [fixture.requestId, fixture.userId]
    );

    assert.equal(users.length, 1);
    assert.equal(profiles.length, 1);
    assert.equal(requests.length, 1);
});

test.after(async () => {
    process.env.ENABLE_PERMANENT_DELETION = "false";

    try {
        if (safeConnection && fixture) {
            await pool.execute(`
                DELETE FROM users
                WHERE id = ? AND username = ? AND email = ?
            `, [
                fixture.userId,
                fixture.username,
                fixture.email
            ]);
        }
    } finally {
        await pool.end();
    }
});
