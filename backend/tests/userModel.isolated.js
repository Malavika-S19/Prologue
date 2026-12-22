const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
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


const {
    findUserByEmail,
    findUserByUsername,
    findUserById,
    createUser
} = require("../models/userModel");

// Generate unique temporary test account details
const uniqueId = randomUUID().replace(/-/g, "").slice(0, 16);

const testUser = {
    full_name: "Prologue Test User",
    username: `test_${uniqueId}`,
    email: `test_${uniqueId}@example.com`
};

const temporaryEmails = [
    testUser.email,
    `duplicate_${uniqueId}@example.com`,
    `rollback_${uniqueId}@example.com`
];

const testPassword = "TemporaryTest@123";

let createdUser;
let passwordHash;
let safeTestDatabase = false;

// Verify database before running write tests
test.before(async () => {
    const [rows] = await pool.query(
        "SELECT DATABASE() AS db"
    );

    assert.equal(rows[0].db, "prologue_test_db");

    assert.equal(process.env.DB_HOST, "localhost");

    assert.notEqual(process.env.NODE_ENV, "production");

    safeTestDatabase = true;

    passwordHash = await bcrypt.hash(testPassword, 10);
});

// Remove only temporary test accounts
test.after(async () => {
    try {
        if (safeTestDatabase) {
            await pool.execute(
                "DELETE FROM users WHERE email IN (?, ?, ?)",
                temporaryEmails
            );
        }
    } finally {
        await pool.end();
    }
});

// TEST 1: Database connection
test("Connect to Prologue database", async () => {
    const [rows] = await pool.query(
        "SELECT DATABASE() AS db"
    );

    assert.equal(rows[0].db, "prologue_test_db");
});

// TEST 2: Nonexistent email
test("Return null for nonexistent email", async () => {
    const result = await findUserByEmail(
        `${randomUUID()}@example.com`
    );

    assert.equal(result, null);
});

// TEST 3: Nonexistent username
test("Return null for nonexistent username", async () => {
    const result = await findUserByUsername(
        randomUUID().replace(/-/g, "")
    );

    assert.equal(result, null);
});

// TEST 4: Nonexistent user ID
test("Return null for nonexistent user ID", async () => {
    const result = await findUserById(0);

    assert.equal(result, null);
});

// TEST 5: Default role
test("Default user role exists", async () => {
    const [rows] = await pool.execute(
        "SELECT name FROM roles WHERE name = ?",
        ["user"]
    );

    assert.equal(rows.length, 1);
    assert.equal(rows[0].name, "user");
});

// TEST 6: Successful user creation
test("Create a new user successfully", async () => {
    createdUser = await createUser({
        ...testUser,
        password_hash: passwordHash
    });

    assert.ok(createdUser.id);
    assert.equal(createdUser.username, testUser.username);
    assert.equal(createdUser.email, testUser.email);
    assert.equal(createdUser.email_verified, false);
});

// TEST 7: Automatic profile creation
test("Automatically create user profile", async () => {
    const [rows] = await pool.execute(
        "SELECT * FROM profiles WHERE user_id = ?",
        [createdUser.id]
    );

    assert.equal(rows.length, 1);
    assert.equal(rows[0].display_name, testUser.full_name);
});

// TEST 8: Default role assignment
test("Assign default user role", async () => {
    const user = await findUserById(createdUser.id);

    assert.ok(user);
    assert.equal(user.role, "user");
});

// TEST 9: Password hash verification
test("Store hashed password instead of plain text", async () => {
    const user = await findUserByEmail(testUser.email);

    assert.ok(user);

    assert.notEqual(
        user.password_hash,
        testPassword
    );

    const isValid = await bcrypt.compare(
        testPassword,
        user.password_hash
    );

    assert.equal(isValid, true);
});

// TEST 10: Duplicate email rejection
test("Reject duplicate email", async () => {
    await assert.rejects(
        () => createUser({
            full_name: "Duplicate Email Test",
            username: `email_${uniqueId}`,
            email: testUser.email,
            password_hash: passwordHash
        }),
        { code: "ER_DUP_ENTRY" }
    );
});

// TEST 11: Duplicate username rejection
test("Reject duplicate username", async () => {
    await assert.rejects(
        () => createUser({
            full_name: "Duplicate Username Test",
            username: testUser.username,
            email: temporaryEmails[1],
            password_hash: passwordHash
        }),
        { code: "ER_DUP_ENTRY" }
    );
});

// TEST 12: Transaction rollback
test("Rollback transaction when profile creation fails", async (t) => {
    const connection = await pool.getConnection();

    const originalExecute = connection.execute.bind(connection);

    let profileInsertAttempted = false;

    // Simulate a failure during profile insertion
    t.mock.method(connection, "execute", async (sql, params) => {
        if (/INSERT\s+INTO\s+profiles/i.test(sql)) {
            profileInsertAttempted = true;
            throw new Error("Simulated profile creation failure");
        }

        return originalExecute(sql, params);
    });

    const getConnectionMock = t.mock.method(
        pool,
        "getConnection",
        async () => connection
    );

    try {
        await assert.rejects(
            () => createUser({
                full_name: "Rollback Test User",
                username: `rollback_${uniqueId}`,
                email: temporaryEmails[2],
                password_hash: passwordHash
            }),
            /Simulated profile creation failure/
        );

        assert.equal(profileInsertAttempted, true);
    } finally {
        getConnectionMock.mock.restore();
        t.mock.restoreAll();
    }

    // Verify that the user insertion was also rolled back
    const user = await findUserByEmail(temporaryEmails[2]);

    assert.equal(user, null);
});