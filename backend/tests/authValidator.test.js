const test = require("node:test");
const assert = require("node:assert/strict");

const {
    validateRegistration
} = require("../validators/authValidator");

// Sample registration details
const validUser = {
    full_name: "Test Reader",
    username: "test_reader",
    email: "reader@example.com",
    password: "Reader@123",
    confirm_password: "Reader@123"
};

// Helper function to simulate an Express request
function runValidator(body) {
    const req = { body };

    const result = {
        status: 200,
        message: null,
        nextCalled: false
    };

    const res = {
        status(code) {
            result.status = code;
            return this;
        },

        json(data) {
            result.message = data.message;
            return this;
        }
    };

    validateRegistration(req, res, () => {
        result.nextCalled = true;
    });

    return { ...result, body: req.body };
}

// Test 1: Valid registration
test("Accept valid registration", () => {
    const result = runValidator({ ...validUser });

    assert.equal(result.nextCalled, true);
});

// Test 2: Missing field
test("Reject missing full name", () => {
    const result = runValidator({
        ...validUser,
        full_name: undefined
    });

    assert.equal(result.status, 400);
    assert.equal(result.nextCalled, false);
});

// Test 3: Invalid username
test("Reject invalid username", () => {
    const result = runValidator({
        ...validUser,
        username: "reader@123"
    });

    assert.equal(result.status, 400);
});

// Test 4: Invalid email
test("Reject invalid email", () => {
    const result = runValidator({
        ...validUser,
        email: "invalidemail"
    });

    assert.equal(result.status, 400);
});

// Test 5: Weak password
test("Reject weak password", () => {
    const result = runValidator({
        ...validUser,
        password: "password",
        confirm_password: "password"
    });

    assert.equal(result.status, 400);
});

// Test 6: Password mismatch
test("Reject mismatched passwords", () => {
    const result = runValidator({
        ...validUser,
        confirm_password: "Different@123"
    });

    assert.equal(result.status, 400);
});

// Test 7: Password exceeds bcrypt limit
test("Reject password exceeding 72 bytes", () => {
    const password = "Aa1@" + "a".repeat(70);

    const result = runValidator({
        ...validUser,
        password,
        confirm_password: password
    });

    assert.equal(result.status, 400);
});

// Test 8: Unauthorized role field
test("Remove unauthorized role field", () => {
    const result = runValidator({
        ...validUser,
        role: "admin"
    });

    assert.equal(result.nextCalled, true);
    assert.equal(result.body.role, undefined);
});

// Test 9: Normalize username and email
test("Normalize registration details", () => {
    const result = runValidator({
        ...validUser,
        username: " Test_Reader ",
        email: " READER@example.com "
    });

    assert.equal(result.nextCalled, true);
    assert.equal(result.body.username, "test_reader");
    assert.equal(result.body.email, "reader@example.com");
});