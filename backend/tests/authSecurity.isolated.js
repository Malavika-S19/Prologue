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
        user.id, user.passwordHash, null, user.email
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
        user.id, user.passwordHash, null, user.email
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
        await sessions.createSession(user.id, user.passwordHash, null, user.email),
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


test("Reject session creation with outdated email", async () => {
    const user = await createVerifiedUser();

    const newEmail = "changed_" + user.email;

    testEmails.push(newEmail);

    await pool.execute(
        "UPDATE users SET email = ? WHERE id = ?",
        [newEmail, user.id]
    );

    assert.equal(
        await sessions.createSession(
            user.id,
            user.passwordHash,
            null,
            user.email
        ),
        null
    );

    const sessionId = await sessions.createSession(
        user.id,
        user.passwordHash,
        null,
        newEmail
    );

    assert.ok(sessionId);
});

test("Reject session creation with outdated username", async () => {
    const user = await createVerifiedUser();

    const newUsername = "new_" + user.username;

    await pool.execute(
        "UPDATE users SET username = ? WHERE id = ?",
        [newUsername, user.id]
    );

    assert.equal(
        await sessions.createSession(
            user.id,
            user.passwordHash,
            null,
            user.username
        ),
        null
    );

    const sessionId = await sessions.createSession(
        user.id,
        user.passwordHash,
        null,
        newUsername
    );

    assert.ok(sessionId);
});

test("Reject session creation with outdated password hash", async () => {
    const user = await createVerifiedUser();

    const newHash = await bcrypt.hash(
        "UpdatedSecurity@456", 12
    );

    await pool.execute(
        "UPDATE users SET password_hash = ? WHERE id = ?",
        [newHash, user.id]
    );

    assert.equal(
        await sessions.createSession(
            user.id,
            user.passwordHash,
            null,
            user.email
        ),
        null
    );

    const sessionId = await sessions.createSession(
        user.id,
        newHash,
        null,
        user.email
    );

    assert.ok(sessionId);
});


 // Advanced account security models

const emailChanges = require("../models/emailChangeModel");
const reactivations = require("../models/reactivationModel");
const recovery = require("../models/passwordResetModel");
const accounts = require("../models/accountModel");
const accountVerificationService = require("../services/accountVerificationService");
const securityEmailService = require("../services/emailService");

const makeEmailChange = async () => {
    const user = await createVerifiedUser();
    const newEmail = "changed_" + user.email;

    testEmails.push(newEmail);

    const result = await emailChanges.createEmailChange(
        user.id, user.passwordHash, newEmail
    );

    assert.equal(result.status, "success");

    return { user, newEmail, otp: result.otp };
};

const makeReactivation = async () => {
    const user = await createVerifiedUser();

    assert.equal(
        await accounts.deactivateAccount(
            user.id, user.passwordHash
        ),
        true
    );

    const result = await reactivations.createReactivation(
        user.id, user.passwordHash, user.email
    );

    assert.equal(result.status, "success");

    return { user, otp: result.otp };
};

const wrongCode = otp =>
    otp === "000000" ? "111111" : "000000";

test("Reject expired email change OTP", async () => {
    const { user, otp } = await makeEmailChange();

    await pool.execute(
        `UPDATE email_change_requests
         SET expires_at = UTC_TIMESTAMP() - INTERVAL 1 MINUTE
         WHERE user_id = ?`,
        [user.id]
    );

    const result = await emailChanges.verifyEmailChange(
        user.id, user.passwordHash, otp
    );

    assert.equal(result.status, "invalid_otp");
});

test("Block email change after five incorrect OTP attempts", async () => {
    const { user, otp } = await makeEmailChange();

    for (let i = 0; i < 5; i++) {
        const result = await emailChanges.verifyEmailChange(
            user.id, user.passwordHash, wrongCode(otp)
        );

        assert.equal(result.status, "invalid_otp");
    }

    const result = await emailChanges.verifyEmailChange(
        user.id, user.passwordHash, otp
    );

    assert.equal(result.status, "invalid_otp");

    const [rows] = await pool.execute(
        "SELECT attempts FROM email_change_requests WHERE user_id = ?",
        [user.id]
    );

    assert.equal(Number(rows[0].attempts), 5);
});

test("Reject duplicate target email", async () => {
    const first = await createVerifiedUser();
    const second = await createVerifiedUser();

    const result = await emailChanges.createEmailChange(
        first.id, first.passwordHash, second.email
    );

    assert.equal(result.status, "email_taken");
});

test("Reject email taken after OTP creation", async () => {
    const { user, newEmail, otp } = await makeEmailChange();
    const other = await createVerifiedUser();

    await pool.execute(
        "UPDATE users SET email = ? WHERE id = ?",
        [newEmail, other.id]
    );

    const result = await emailChanges.verifyEmailChange(
        user.id, user.passwordHash, otp
    );

    assert.equal(result.status, "email_taken");

    const [rows] = await pool.execute(
        "SELECT email FROM users WHERE id = ?",
        [user.id]
    );

    assert.equal(rows[0].email, user.email);
});

test("Concurrent email change verification succeeds only once", async () => {
    const { user, otp } = await makeEmailChange();

    const results = await Promise.all([
        emailChanges.verifyEmailChange(
            user.id, user.passwordHash, otp
        ),
        emailChanges.verifyEmailChange(
            user.id, user.passwordHash, otp
        )
    ]);

    assert.equal(
        results.filter(r => r.status === "success").length,
        1
    );
});

test("Password change invalidates pending email change", async () => {
    const { user, otp } = await makeEmailChange();

    const newHash = await bcrypt.hash(
        "NewSecurity@456", 12
    );

    assert.equal(
        await accounts.changePassword(
            user.id, user.passwordHash, newHash
        ),
        true
    );

    const [rows] = await pool.execute(
        "SELECT invalidated_at FROM email_change_requests WHERE user_id = ?",
        [user.id]
    );

    assert.ok(rows[0].invalidated_at);

    const result = await emailChanges.verifyEmailChange(
        user.id, newHash, otp
    );

    assert.equal(result.status, "invalid_otp");
});

test("Reject password recovery using outdated email", async () => {
    const user = await createVerifiedUser();
    const newEmail = "changed_" + user.email;

    testEmails.push(newEmail);

    await pool.execute(
        "UPDATE users SET email = ? WHERE id = ?",
        [newEmail, user.id]
    );

    const result = await recovery.createPasswordReset(
        user.id, user.email
    );

    assert.equal(result.success, false);

    const valid = await recovery.createPasswordReset(
        user.id, newEmail
    );

    assert.equal(valid.success, true);

    assert.equal(
        await recovery.verifyResetOTP(
            user.id, valid.otp, user.email
        ),
        null
    );

    assert.ok(
        await recovery.verifyResetOTP(
            user.id, valid.otp, newEmail
        )
    );
});

test("Reject expired reactivation OTP", async () => {
    const { user, otp } = await makeReactivation();

    await pool.execute(
        `UPDATE account_reactivation_requests
         SET expires_at = UTC_TIMESTAMP() - INTERVAL 1 MINUTE
         WHERE user_id = ?`,
        [user.id]
    );

    const result = await reactivations.verifyReactivation(
        user.id, user.passwordHash, otp, user.email
    );

    assert.equal(result.status, "invalid_otp");
});

test("Block reactivation after five incorrect OTP attempts", async () => {
    const { user, otp } = await makeReactivation();

    for (let i = 0; i < 5; i++) {
        const result = await reactivations.verifyReactivation(
            user.id, user.passwordHash,
            wrongCode(otp), user.email
        );

        assert.equal(result.status, "invalid_otp");
    }

    const result = await reactivations.verifyReactivation(
        user.id, user.passwordHash, otp, user.email
    );

    assert.equal(result.status, "invalid_otp");

    const [rows] = await pool.execute(
        "SELECT attempts FROM account_reactivation_requests WHERE user_id = ?",
        [user.id]
    );

    assert.equal(Number(rows[0].attempts), 5);
});

test("Suspended account cannot reactivate itself", async () => {
    const { user, otp } = await makeReactivation();

    await pool.execute(
        "UPDATE users SET status = 'suspended' WHERE id = ?",
        [user.id]
    );

    const result = await reactivations.verifyReactivation(
        user.id, user.passwordHash, otp, user.email
    );

    assert.equal(result.status, "unavailable");

    const request = await reactivations.createReactivation(
        user.id, user.passwordHash, user.email
    );

    assert.equal(request.status, "unavailable");
});

test("Concurrent reactivation succeeds only once", async () => {
    const { user, otp } = await makeReactivation();

    const results = await Promise.all([
        reactivations.verifyReactivation(
            user.id, user.passwordHash, otp, user.email
        ),
        reactivations.verifyReactivation(
            user.id, user.passwordHash, otp, user.email
        )
    ]);

    assert.equal(
        results.filter(r => r.status === "success").length,
        1
    );
});

test("Reject reactivation using outdated email", async () => {
    const { user, otp } = await makeReactivation();
    const newEmail = "changed_" + user.email;

    testEmails.push(newEmail);

    await pool.execute(
        "UPDATE users SET email = ? WHERE id = ?",
        [newEmail, user.id]
    );

    const request = await reactivations.createReactivation(
        user.id, user.passwordHash, user.email
    );

    assert.equal(request.status, "unavailable");

    const result = await reactivations.verifyReactivation(
        user.id, user.passwordHash, otp, user.email
    );

    assert.equal(result.status, "unavailable");
});

test("Email change remains successful if security notification fails", async () => {
    const { user, newEmail, otp } = await makeEmailChange();

    const original =
        securityEmailService.sendEmailChangeNotification;

    securityEmailService.sendEmailChangeNotification =
        async () => {
            throw new Error("Simulated delivery failure");
        };

    try {
        const result =
            await accountVerificationService.verifyEmailChange(
                user.id, "SecurityTest@123", otp
            );

        assert.equal(result.status, "success");
        assert.equal(result.notification_sent, false);
        assert.equal(result.email, newEmail);

        const [rows] = await pool.execute(
            "SELECT email FROM users WHERE id = ?",
            [user.id]
        );

        assert.equal(rows[0].email, newEmail);

    } finally {
        securityEmailService.sendEmailChangeNotification =
            original;
    }
});
