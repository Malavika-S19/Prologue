const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

// Safety: refuse to run against the development database.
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

const fixtures = [];
const auditIds = [];
const mediaIds = [];
let roles = {};
let safeConnection = false;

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

    const [roleRows] = await pool.query(
        "SELECT id, name FROM roles"
    );

    for (const role of roleRows) {
        roles[role.name] = role.id;
    }

    process.env.ENABLE_PERMANENT_DELETION = "true";
});

async function createFixture(options = {}) {
    const username =
        "permtest_" + crypto.randomBytes(8).toString("hex");

    const email = username + "@example.invalid";

    const [result] = await pool.execute(
        `INSERT INTO users
        (role_id, full_name, username, email,
         password_hash, email_verified_at, status)
        VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP(), ?)`,
        [
            roles[options.role || "user"],
            "Temporary Deletion Test",
            username,
            email,
            "unused-test-password-hash",
            options.status || "deactivated"
        ]
    );

    const userId = String(result.insertId);

    fixtures.push({ userId, username, email });

    const publicId = options.invalidMedia
        ? "invalid-test-media"
        : "prologue/profile-pictures/" + crypto.randomUUID();

    mediaIds.push(publicId);

    await pool.execute(
        `INSERT INTO profiles
        (user_id, display_name, profile_picture_public_id)
        VALUES (?, ?, ?)`,
        [userId, "Temporary Test Profile", publicId]
    );

    const scheduledDays = options.future ? 1 : 8;

    const [request] = await pool.execute(
        `INSERT INTO account_deletion_requests
        (user_id, otp_hash, expires_at, verified_at,
         scheduled_at, delete_after, cancelled_at)
        VALUES (
            ?, ?,
            UTC_TIMESTAMP() - INTERVAL 1 DAY,
            TIMESTAMPADD(DAY, ?, UTC_TIMESTAMP()),
            TIMESTAMPADD(DAY, ?, UTC_TIMESTAMP()),
            TIMESTAMPADD(DAY, ?, UTC_TIMESTAMP()),
            IF(? = 1, UTC_TIMESTAMP(), NULL)
        )`,
        [
            userId,
            "a".repeat(64),
            -scheduledDays,
            -scheduledDays,
            7 - scheduledDays,
            options.cancelled ? 1 : 0
        ]
    );

    return {
        userId,
        requestId: String(request.insertId),
        publicId
    };
}

async function userExists(userId) {
    const [rows] = await pool.execute(
        "SELECT id FROM users WHERE id = ?",
        [userId]
    );

    return rows.length === 1;
}

test("Permanent deletion is disabled by default", async () => {
    const f = await createFixture();

    process.env.ENABLE_PERMANENT_DELETION = "false";

    try {
        const result = await permanentlyDeleteAccount(
            f.userId, f.requestId
        );

        assert.equal(result.status, "disabled");
        assert.equal(await userExists(f.userId), true);
    } finally {
        process.env.ENABLE_PERMANENT_DELETION = "true";
    }
});

test("Eligible account is permanently deleted", async () => {
    const f = await createFixture();

    const result = await permanentlyDeleteAccount(
        f.userId, f.requestId
    );

    assert.equal(result.status, "deleted");
    assert.equal(await userExists(f.userId), false);
});

test("Associated profile and deletion request are removed", async () => {
    const f = await createFixture();

    const result = await permanentlyDeleteAccount(
        f.userId, f.requestId
    );

    assert.equal(result.status, "deleted");

    const [profiles] = await pool.execute(
        "SELECT id FROM profiles WHERE user_id = ?",
        [f.userId]
    );

    const [requests] = await pool.execute(
        "SELECT id FROM account_deletion_requests WHERE user_id = ?",
        [f.userId]
    );

    assert.equal(profiles.length, 0);
    assert.equal(requests.length, 0);
});

test("Audit history is preserved and personal reason redacted", async () => {
    const f = await createFixture();

    const [audit] = await pool.execute(
        `INSERT INTO role_change_logs
        (user_id, changed_by, old_role_id, new_role_id, reason)
        VALUES (?, ?, ?, ?, ?)`,
        [
            f.userId,
            f.userId,
            roles.moderator,
            roles.user,
            "Temporary personal information"
        ]
    );

    auditIds.push(String(audit.insertId));

    const result = await permanentlyDeleteAccount(
        f.userId, f.requestId
    );

    assert.equal(result.status, "deleted");

    const [rows] = await pool.execute(
        "SELECT * FROM role_change_logs WHERE id = ?",
        [String(audit.insertId)]
    );

    assert.equal(rows.length, 1);
    assert.equal(rows[0].user_id, null);
    assert.equal(rows[0].changed_by, null);
    assert.equal(
        rows[0].reason,
        "Redacted for account privacy"
    );
    assert.equal(String(rows[0].old_role_id), String(roles.moderator));
    assert.equal(String(rows[0].new_role_id), String(roles.user));
});

test("Profile picture is queued for media cleanup", async () => {
    const f = await createFixture();

    const result = await permanentlyDeleteAccount(
        f.userId, f.requestId
    );

    assert.equal(result.status, "deleted");

    const [rows] = await pool.execute(
        "SELECT * FROM media_cleanup_queue WHERE public_id = ?",
        [f.publicId]
    );

    assert.equal(rows.length, 1);
    assert.equal(rows[0].status, "pending");
    assert.equal(rows[0].resource_type, "image");
    assert.equal(Number(rows[0].attempts), 0);
});

async function assertProtected(options) {
    const f = await createFixture(options);

    const result = await permanentlyDeleteAccount(
        f.userId, f.requestId
    );

    assert.equal(result.status, "ineligible");
    assert.equal(await userExists(f.userId), true);
}

test("Seven-day waiting period is enforced", async () => {
    await assertProtected({ future: true });
});

test("Cancelled deletion request is protected", async () => {
    await assertProtected({ cancelled: true });
});

test("Active account is protected", async () => {
    await assertProtected({ status: "active" });
});

test("Administrator account is protected", async () => {
    await assertProtected({ role: "admin" });
});

test("Moderator account is protected", async () => {
    await assertProtected({ role: "moderator" });
});

test("Incorrect deletion request ID is rejected", async () => {
    const f = await createFixture();

    const result = await permanentlyDeleteAccount(
        f.userId, "0"
    );

    assert.equal(result.status, "ineligible");
    assert.equal(await userExists(f.userId), true);
});

test("Repeated permanent deletion is rejected", async () => {
    const f = await createFixture();

    const first = await permanentlyDeleteAccount(
        f.userId, f.requestId
    );

    const second = await permanentlyDeleteAccount(
        f.userId, f.requestId
    );

    assert.equal(first.status, "deleted");
    assert.equal(second.status, "ineligible");
});

test("Concurrent deletion succeeds only once", async () => {
    const f = await createFixture();

    const results = await Promise.all([
        permanentlyDeleteAccount(f.userId, f.requestId),
        permanentlyDeleteAccount(f.userId, f.requestId)
    ]);

    assert.equal(
        results.filter(r => r.status === "deleted").length,
        1
    );

    assert.equal(await userExists(f.userId), false);
});

test("Invalid media ID causes transaction rollback", async () => {
    const f = await createFixture({ invalidMedia: true });

    await assert.rejects(
        permanentlyDeleteAccount(f.userId, f.requestId),
        /Invalid media public ID/
    );

    assert.equal(await userExists(f.userId), true);

    const [profiles] = await pool.execute(
        "SELECT id FROM profiles WHERE user_id = ?",
        [f.userId]
    );

    assert.equal(profiles.length, 1);
});

test.after(async () => {
    process.env.ENABLE_PERMANENT_DELETION = "false";

    try {
        if (safeConnection) {
            for (const id of auditIds) {
                await pool.execute(
                    "DELETE FROM role_change_logs WHERE id = ?",
                    [id]
                );
            }

            for (const f of fixtures) {
                await pool.execute(
                    `DELETE FROM users
                     WHERE id = ? AND username = ? AND email = ?`,
                    [f.userId, f.username, f.email]
                );
            }

            for (const publicId of mediaIds) {
                await pool.execute(
                    "DELETE FROM media_cleanup_queue WHERE public_id = ?",
                    [publicId]
                );
            }
        }
    } finally {
        await pool.end();
    }
});
