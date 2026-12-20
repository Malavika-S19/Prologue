const test = require("node:test");
const assert = require("node:assert/strict");

const {
    generateOTP,
    hashOTP,
    verifyOTP,
    getOTPExpiry,
    isOTPExpired,
    OTP_EXPIRY_MINUTES
} = require("../services/otpService");

const userId = 1;
const purpose = "email_verification";
const sampleOTP = "583921";

// TEST 1: Generate exactly six digits
test("Generate a valid six-digit OTP", () => {
    for (let i = 0; i < 100; i++) {
        const otp = generateOTP();

        assert.equal(typeof otp, "string");
        assert.match(otp, /^\d{6}$/);
    }
});

// TEST 2: Support leading zeros
test("Support OTPs beginning with zero", () => {
    const otp = "012345";
    const hash = hashOTP(otp, userId, purpose);

    assert.equal(
        verifyOTP(otp, hash, userId, purpose),
        true
    );
});

// TEST 3: Generate valid HMAC hash
test("Generate a valid HMAC-SHA256 hash", () => {
    const hash = hashOTP(sampleOTP, userId, purpose);

    assert.match(hash, /^[a-f0-9]{64}$/);
    assert.notEqual(hash, sampleOTP);
});

// TEST 4: Verify correct OTP
test("Accept the correct OTP", () => {
    const hash = hashOTP(sampleOTP, userId, purpose);

    assert.equal(
        verifyOTP(sampleOTP, hash, userId, purpose),
        true
    );
});

// TEST 5: Reject incorrect OTP
test("Reject an incorrect OTP", () => {
    const hash = hashOTP(sampleOTP, userId, purpose);

    assert.equal(
        verifyOTP("111111", hash, userId, purpose),
        false
    );
});

// TEST 6: Reject invalid OTP format
test("Reject invalid OTP formats", () => {
    const hash = hashOTP(sampleOTP, userId, purpose);

    const invalidOTPs = [
        "123",
        "1234567",
        "abcdef",
        "",
        null,
        undefined,
        583921
    ];

    for (const otp of invalidOTPs) {
        assert.equal(
            verifyOTP(otp, hash, userId, purpose),
            false
        );
    }
});

// TEST 7: Reject OTP for another user
test("Reject OTP belonging to a different user", () => {
    const hash = hashOTP(sampleOTP, userId, purpose);

    assert.equal(
        verifyOTP(sampleOTP, hash, 2, purpose),
        false
    );
});

// TEST 8: Reject OTP for another purpose
test("Reject OTP used for a different purpose", () => {
    const hash = hashOTP(sampleOTP, userId, purpose);

    assert.equal(
        verifyOTP(
            sampleOTP,
            hash,
            userId,
            "password_reset"
        ),
        false
    );
});

// TEST 9: Reject invalid stored hash
test("Reject invalid stored OTP hashes", () => {
    const invalidHashes = [
        "",
        "invalid_hash",
        null,
        undefined,
        "z".repeat(64)
    ];

    for (const hash of invalidHashes) {
        assert.equal(
            verifyOTP(sampleOTP, hash, userId, purpose),
            false
        );
    }
});

// TEST 10: Verify five-minute expiry
test("Generate a five-minute OTP expiry", () => {
    const before = Date.now();

    const expiry = getOTPExpiry().getTime();

    const after = Date.now();

    assert.equal(OTP_EXPIRY_MINUTES, 5);

    assert.ok(expiry >= before + 300000);
    assert.ok(expiry <= after + 300000);
});

// TEST 11: Detect expired OTP
test("Detect an expired OTP", () => {
    const expiredTime = new Date(Date.now() - 1000);

    assert.equal(
        isOTPExpired(expiredTime),
        true
    );
});

// TEST 12: Recognise unexpired OTP
test("Recognise an unexpired OTP", () => {
    const futureTime = new Date(Date.now() + 60000);

    assert.equal(
        isOTPExpired(futureTime),
        false
    );
});