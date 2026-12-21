"use strict";

const MAX_ID = 18446744073709551615n;

function validateId(value) {
    return (
        typeof value === "string" &&
        /^[1-9][0-9]{0,19}$/.test(value) &&
        BigInt(value) <= MAX_ID
    );
}

function validatePosition(value) {
    return (
        typeof value === "number" &&
        Number.isFinite(value) &&
        value >= 0 &&
        value <= 100 &&
        Number(value.toFixed(2)) === value
    );
}

function validatePage(value) {
    if (value === undefined) {
        return 1;
    }

    if (
        typeof value !== "string" ||
        !/^[1-9][0-9]{0,3}$/.test(value)
    ) {
        return null;
    }

    return Number(value);
}

function validBody(body, allowedFields) {
    return (
        body !== null &&
        typeof body === "object" &&
        !Array.isArray(body) &&
        Object.keys(body).every(
            key => allowedFields.includes(key)
        )
    );
}

module.exports = {
    validateId,
    validatePosition,
    validatePage,
    validBody
};
