"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
    validateSchedule
} = require("../models/newspaperPublicationModel");

const invalid = {
    code: "INVALID_NEWSPAPER_INPUT"
};

test("Accept UTC publication schedule", () => {
    assert.equal(validateSchedule({
        scheduledAt: "2027-01-01T03:30:00Z"
    }), "2027-01-01 03:30:00");
});

test("Accept valid leap day", () => {
    assert.equal(validateSchedule({
        scheduledAt: "2028-02-29T10:00:00Z"
    }), "2028-02-29 10:00:00");
});

const invalidDates = [
    "",
    null,
    123,
    "2027-02-29T10:00:00Z",
    "2027-02-30T10:00:00Z",
    "2027-13-01T10:00:00Z",
    "2027-01-01",
    "2027-01-01T10:00:00",
    "2027-01-01T10:00:00+05:30",
    "2027-01-01T24:00:00Z",
    "2027-01-01T10:60:00Z",
    "2027-01-01T10:00:60Z",
    "0000-01-01T10:00:00Z"
];

for (const value of invalidDates) {
    test("Reject schedule " + value, () => {
        assert.throws(() => validateSchedule({
            scheduledAt: value
        }), invalid);
    });
}

test("Reject missing schedule", () => {
    assert.throws(() => validateSchedule({}), invalid);
});

test("Reject injected publication status", () => {
    assert.throws(() => validateSchedule({
        scheduledAt: "2027-01-01T03:30:00Z",
        status: "published"
    }), invalid);
});

test("Reject injected administrator ID", () => {
    assert.throws(() => validateSchedule({
        scheduledAt: "2027-01-01T03:30:00Z",
        adminId: "1"
    }), invalid);
});
