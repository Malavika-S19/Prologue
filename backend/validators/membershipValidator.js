const INTERESTS = Object.freeze([
    "reading",
    "creative_writing",
    "ai_stories",
    "poetry",
    "literary_competitions",
    "book_discussions",
    "literary_events"
]);

const BILLING_PERIODS = Object.freeze([
    "monthly",
    "yearly"
]);

function invalid() {
    throw Object.assign(
        new Error("Invalid membership input"),
        { code: "INVALID_MEMBERSHIP_INPUT" }
    );
}

function checkObject(input, allowed) {
    if (
        !input ||
        typeof input !== "object" ||
        Array.isArray(input) ||
        Object.keys(input).some(
            key => !allowed.includes(key)
        )
    ) {
        invalid();
    }
}

function text(value, max) {
    if (
        typeof value !== "string" ||
        /[\x00-\x1F\x7F]/.test(value)
    ) {
        invalid();
    }

    const result = value.trim();

    if (!result || result.length > max) {
        invalid();
    }

    return result;
}

function validateRegistration(input) {
    checkObject(input, [
        "registerNumber",
        "department",
        "interests",
        "acceptTerms",
        "termsVersion"
    ]);

    const registerNumber = text(
        input.registerNumber,
        50
    ).toUpperCase();

    if (!/^[A-Z0-9][A-Z0-9/-]{2,49}$/.test(
        registerNumber
    )) {
        invalid();
    }

    const department = text(
        input.department,
        100
    );

    if (
        input.acceptTerms !== true ||
        !Array.isArray(input.interests) ||
        input.interests.length > INTERESTS.length ||
        input.interests.some(
            interest => !INTERESTS.includes(interest)
        ) ||
        new Set(input.interests).size !==
            input.interests.length
    ) {
        invalid();
    }

    return {
        registerNumber,
        department,
        interests: [...input.interests],
        termsVersion: text(input.termsVersion, 50)
    };
}

function validatePlan(input) {
    checkObject(input, [
        "name",
        "billingPeriod",
        "amountMinor",
        "benefits",
        "isActive"
    ]);

    if (
        !BILLING_PERIODS.includes(input.billingPeriod) ||
        !Number.isSafeInteger(input.amountMinor) ||
        input.amountMinor < 1 ||
        input.amountMinor > 4294967295 ||
        typeof input.isActive !== "boolean"
    ) {
        invalid();
    }

    return {
        name: text(input.name, 100),
        billingPeriod: input.billingPeriod,
        amountMinor: input.amountMinor,
        benefits: text(input.benefits, 5000),
        isActive: input.isActive
    };
}

function validateId(value) {
    if (
        typeof value !== "string" ||
        !/^[1-9][0-9]{0,19}$/.test(value) ||
        BigInt(value) > 18446744073709551615n
    ) {
        invalid();
    }

    return value;
}

module.exports = {
    INTERESTS,
    BILLING_PERIODS,
    validateRegistration,
    validatePlan,
    validateId
};
