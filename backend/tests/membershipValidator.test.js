const test = require("node:test");
const assert = require("node:assert/strict");

const {
    validateRegistration,
    validatePlan,
    validateId
} = require("../validators/membershipValidator");

const registration = {
    registerNumber: "abc123",
    department: "Computer Science",
    interests: ["reading", "poetry"],
    acceptTerms: true,
    termsVersion: "1.0"
};

const plan = {
    name: "Monthly Membership",
    billingPeriod: "monthly",
    amountMinor: 10000,
    benefits: "Test membership benefits",
    isActive: false
};

function invalid(callback) {
    assert.throws(callback, {
        code: "INVALID_MEMBERSHIP_INPUT"
    });
}

test("Membership registration accepts valid input", () => {
    const result = validateRegistration(registration);
    assert.equal(result.registerNumber, "ABC123");
    assert.equal(result.department, "Computer Science");
    assert.deepEqual(result.interests, ["reading", "poetry"]);
});

const invalidRegistrations = [
    ["missing register number", { registerNumber: undefined }],
    ["empty register number", { registerNumber: "" }],
    ["invalid register number", { registerNumber: "<script>" }],
    ["short register number", { registerNumber: "A" }],
    ["empty department", { department: " " }],
    ["long department", { department: "A".repeat(101) }],
    ["unknown interest", { interests: ["unknown"] }],
    ["duplicate interests", { interests: ["reading", "reading"] }],
    ["invalid interests", { interests: "reading" }],
    ["unaccepted terms", { acceptTerms: false }],
    ["string terms acceptance", { acceptTerms: "true" }],
    ["missing terms version", { termsVersion: undefined }],
    ["status injection", { status: "active" }],
    ["role injection", { role: "admin" }],
    ["user ID injection", { userId: "2" }],
    ["email injection", { email: "other@example.com" }],
    ["price injection", { amountMinor: 1 }]
];

for (const [name, changes] of invalidRegistrations) {
    test("Registration rejects " + name, () => {
        invalid(() => validateRegistration({
            ...registration,
            ...changes
        }));
    });
}

test("Plan accepts valid monthly input", () => {
    assert.deepEqual(validatePlan(plan), plan);
});

test("Plan accepts yearly billing period", () => {
    assert.equal(
        validatePlan({
            ...plan,
            billingPeriod: "yearly"
        }).billingPeriod,
        "yearly"
    );
});

const invalidPlans = [
    ["zero amount", { amountMinor: 0 }],
    ["negative amount", { amountMinor: -1 }],
    ["fractional amount", { amountMinor: 10.5 }],
    ["string amount", { amountMinor: "10000" }],
    ["overflow amount", { amountMinor: 4294967296 }],
    ["unsupported billing", { billingPeriod: "weekly" }],
    ["empty name", { name: "" }],
    ["empty benefits", { benefits: "" }],
    ["invalid active flag", { isActive: "true" }],
    ["currency injection", { currency: "USD" }]
];

for (const [name, changes] of invalidPlans) {
    test("Plan rejects " + name, () => {
        invalid(() => validatePlan({
            ...plan,
            ...changes
        }));
    });
}

test("Membership ID accepts valid bigint string", () => {
    assert.equal(
        validateId("18446744073709551615"),
        "18446744073709551615"
    );
});

for (const value of [
    "0",
    "-1",
    "01",
    "1.5",
    "18446744073709551616",
    1,
    null
]) {
    test("Membership ID rejects " + String(value), () => {
        invalid(() => validateId(value));
    });
}
