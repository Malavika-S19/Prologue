const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const bcrypt = require("bcryptjs");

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

const deletion = require("../models/accountDeletionModel");
const cancellation = require("../models/accountDeletionCancellationModel");
const reactivation = require("../models/reactivationModel");
const eligibility = require("../models/permanentDeletionModel");
const transaction = require("../models/permanentDeletionTransactionModel");

const testUsers = [];

async function createUser(role = "user") {
    const unique = crypto.randomBytes(8).toString("hex");

    const username = "delsec_" + unique;
    const email = username + "@example.com";
    const passwordHash = await bcrypt.hash("SecurityTest@123", 12);

    const [result] = await pool.execute(
        `INSERT INTO users
         (role_id, full_name, username, email,
          password_hash, email_verified_at, status)
         SELECT id, ?, ?, ?, ?, UTC_TIMESTAMP(), 'active'
         FROM roles WHERE name = ?`,
        [
            "Temporary Deletion Security User",
            username,
            email,
            passwordHash,
            role
        ]
    );

    assert.equal(result.affectedRows, 1);

    const user = {
        id: String(result.insertId),
        username,
        email,
        passwordHash
    };

    testUsers.push(user);

    await pool.execute(
        `INSERT INTO profiles (user_id, display_name) VALUES (?, 'Temporary Security User')`,
        [user.id]
    );

    return user;
}

async function createDeletion(user) {
    const result = await deletion.createDeletionRequest(
        user.id,
        user.passwordHash,
        user.email
    );

    assert.equal(result.status, "success");

    return result.otp;
}

async function scheduleDeletion(user) {
    const otp = await createDeletion(user);

    const result = await deletion.verifyDeletionRequest(
        user.id,
        user.passwordHash,
        user.email,
        otp
    );

    assert.equal(result.status, "success");

    return result;
}

async function createCancellation(user) {
    const result = await cancellation.createCancellationRequest(
        user.id,
        user.passwordHash,
        user.email
    );

    assert.equal(result.status, "success");

    return result.otp;
}

function wrongOTP(otp) {
    return otp === "000000" ? "111111" : "000000";
}

after(async () => {
    try {
        for (const user of testUsers) {
            await pool.execute(
                `DELETE FROM users
                 WHERE id = ?
                 AND username = ?
                 AND email = ?`,
                [user.id, user.username, user.email]
            );
        }
    } finally {
        await pool.end();
    }
});

test("Expired deletion OTP is rejected", async () => {
    const user = await createUser();
    const otp = await createDeletion(user);

    await pool.execute(
        `UPDATE account_deletion_requests
         SET expires_at = UTC_TIMESTAMP() - INTERVAL 1 SECOND
         WHERE user_id = ?`,
        [user.id]
    );

    const result = await deletion.verifyDeletionRequest(
        user.id, user.passwordHash, user.email, otp
    );

    assert.equal(result.status, "invalid_otp");
});

test("Five incorrect deletion OTP attempts block verification", async () => {
    const user = await createUser();
    const otp = await createDeletion(user);

    for (let i = 0; i < 5; i++) {
        const result = await deletion.verifyDeletionRequest(
            user.id, user.passwordHash,
            user.email, wrongOTP(otp)
        );

        assert.equal(result.status, "invalid_otp");
    }

    const result = await deletion.verifyDeletionRequest(
        user.id, user.passwordHash, user.email, otp
    );

    assert.equal(result.status, "invalid_otp");
});

test("Concurrent deletion verification succeeds only once", async () => {
    const user = await createUser();
    const otp = await createDeletion(user);

    const results = await Promise.all([
        deletion.verifyDeletionRequest(
            user.id, user.passwordHash, user.email, otp
        ),
        deletion.verifyDeletionRequest(
            user.id, user.passwordHash, user.email, otp
        )
    ]);

    assert.equal(
        results.filter(r => r.status === "success").length,
        1
    );
});

test("Administrator cannot schedule self-deletion", async () => {
    const user = await createUser("admin");

    const result = await deletion.createDeletionRequest(
        user.id, user.passwordHash, user.email
    );

    assert.notEqual(result.status, "success");
});

test("Moderator cannot schedule self-deletion", async () => {
    const user = await createUser("moderator");

    const result = await deletion.createDeletionRequest(
        user.id, user.passwordHash, user.email
    );

    assert.notEqual(result.status, "success");
});

test("Outdated password hash cannot verify deletion", async () => {
    const user = await createUser();
    const otp = await createDeletion(user);

    const newHash = await bcrypt.hash("ChangedPassword@123", 12);

    await pool.execute(
        "UPDATE users SET password_hash = ? WHERE id = ?",
        [newHash, user.id]
    );

    const result = await deletion.verifyDeletionRequest(
        user.id, user.passwordHash, user.email, otp
    );

    assert.notEqual(result.status, "success");

    const currentHashResult =
        await deletion.verifyDeletionRequest(
            user.id, newHash, user.email, otp
        );

    assert.notEqual(currentHashResult.status, "success");
});

test("Ordinary reactivation cannot bypass scheduled deletion", async () => {
    const user = await createUser();
    await scheduleDeletion(user);

    const account = await reactivation.getReactivationAccount(
        user.email
    );

    assert.equal(account, null);

    const result = await reactivation.createReactivation(
        user.id, user.passwordHash, user.email
    );

    assert.notEqual(result.status, "success");
});

test("Expired cancellation OTP is rejected", async () => {
    const user = await createUser();
    await scheduleDeletion(user);

    const otp = await createCancellation(user);

    await pool.execute(
        `UPDATE account_deletion_cancellations AS c
         INNER JOIN account_deletion_requests AS d
         ON c.deletion_request_id = d.id
         SET c.expires_at =
             UTC_TIMESTAMP() - INTERVAL 1 SECOND
         WHERE d.user_id = ?`,
        [user.id]
    );

    const result = await cancellation.verifyCancellation(
        user.id, user.passwordHash, user.email, otp
    );

    assert.equal(result.status, "invalid_otp");
});

test("Five incorrect cancellation OTP attempts block verification", async () => {
    const user = await createUser();
    await scheduleDeletion(user);

    const otp = await createCancellation(user);

    for (let i = 0; i < 5; i++) {
        const result = await cancellation.verifyCancellation(
            user.id, user.passwordHash,
            user.email, wrongOTP(otp)
        );

        assert.equal(result.status, "invalid_otp");
    }

    const result = await cancellation.verifyCancellation(
        user.id, user.passwordHash, user.email, otp
    );

    assert.equal(result.status, "invalid_otp");
});

test("Concurrent cancellation succeeds only once", async () => {
    const user = await createUser();
    await scheduleDeletion(user);

    const otp = await createCancellation(user);

    const results = await Promise.all([
        cancellation.verifyCancellation(
            user.id, user.passwordHash, user.email, otp
        ),
        cancellation.verifyCancellation(
            user.id, user.passwordHash, user.email, otp
        )
    ]);

    assert.equal(
        results.filter(r => r.status === "success").length,
        1
    );
});

test("Expired deletion remains cancellable while worker is disabled", async () => {
    const user = await createUser();
    await scheduleDeletion(user);

    await pool.execute(
        `UPDATE account_deletion_requests
         SET scheduled_at = UTC_TIMESTAMP() - INTERVAL 8 DAY,
             delete_after = UTC_TIMESTAMP() - INTERVAL 1 DAY
         WHERE user_id = CAST(? AS UNSIGNED)`,
        [user.id]
    );

    process.env.ENABLE_PERMANENT_DELETION = "true";

    try {
        const blocked =
            await cancellation.getCancellationAccount(user.email);

        assert.equal(blocked, null);

        const result = await cancellation.createCancellationRequest(
            user.id, user.passwordHash, user.email
        );

        assert.equal(result.status, "unavailable");
    } finally {
        process.env.ENABLE_PERMANENT_DELETION = "false";
    }

    const account =
        await cancellation.getCancellationAccount(user.email);

    assert.ok(account);

    const otp = await createCancellation(user);

    const result = await cancellation.verifyCancellation(
        user.id, user.passwordHash, user.email, otp
    );

    assert.equal(result.status, "success");

    const [users] = await pool.execute(
        "SELECT status FROM users WHERE id = CAST(? AS UNSIGNED)",
        [user.id]
    );

    assert.equal(users[0].status, "active");

    const [requests] = await pool.execute(
        `SELECT cancelled_at
         FROM account_deletion_requests
         WHERE user_id = CAST(? AS UNSIGNED)
         AND scheduled_at IS NOT NULL`,
        [user.id]
    );

    assert.equal(requests.length, 1);
    assert.ok(requests[0].cancelled_at);
});

test("Cancelled account is excluded from permanent deletion candidates", async () => {
    const user = await createUser();
    await scheduleDeletion(user);

    const otp = await createCancellation(user);

    const result = await cancellation.verifyCancellation(
        user.id, user.passwordHash, user.email, otp
    );

    assert.equal(result.status, "success");

    await pool.execute(
        `UPDATE account_deletion_requests
         SET scheduled_at = UTC_TIMESTAMP() - INTERVAL 8 DAY,
             delete_after = UTC_TIMESTAMP() - INTERVAL 1 DAY
         WHERE user_id = ?`,
        [user.id]
    );

    const candidates = await eligibility.getEligibleAccounts(100);

    assert.equal(
        candidates.some(row =>
            String(row.user_id) === user.id
        ),
        false
    );
});

test("Permanent deletion remains disabled", async () => {
    const user = await createUser();
    await scheduleDeletion(user);

    const [rows] = await pool.execute(
        `SELECT id FROM account_deletion_requests
         WHERE user_id = ?`,
        [user.id]
    );

    const result = await transaction.permanentlyDeleteAccount(
        user.id, rows[0].id
    );

    assert.equal(result.status, "disabled");

    const [users] = await pool.execute(
        "SELECT id FROM users WHERE id = ?",
        [user.id]
    );

    assert.equal(users.length, 1);
});
