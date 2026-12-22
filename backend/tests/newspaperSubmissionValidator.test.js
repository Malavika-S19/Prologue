"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
    validateSubmission,
    validateReview,
    validateStatus,
    validatePlacement
} = require("../validators/newspaperSubmissionValidator");

const invalid = {
    code: "INVALID_NEWSPAPER_INPUT"
};

const submission = {
    title: "A New Beginning",
    content: "An original literary contribution.",
    category: "poetry"
};

test("Accept valid submission", () => {
    assert.deepEqual(
        validateSubmission(submission),
        submission
    );
});

for (const category of [
    "poetry",
    "short_story",
    "essay",
    "creative_writing",
    "book_review"
]) {
    test("Accept submission category " + category, () => {
        assert.equal(validateSubmission({
            ...submission,
            category
        }).category, category);
    });
}

const invalidSubmissions = [
    { title: "" },
    { title: "a".repeat(201) },
    { content: "" },
    { content: "a".repeat(15001) },
    { category: "unknown" },
    { status: "approved" },
    { userId: "1" },
    { authorName: "Another author" },
    { reviewedBy: "1" }
];

for (const fields of invalidSubmissions) {
    test("Reject submission " + Object.keys(fields)[0], () => {
        assert.throws(() => validateSubmission({
            ...submission,
            ...fields
        }), invalid);
    });
}

test("Approve submission without note", () => {
    assert.deepEqual(validateReview({
        status: "approved"
    }), {
        status: "approved",
        reviewNote: null
    });
});

test("Reject submission with reason", () => {
    assert.deepEqual(validateReview({
        status: "rejected",
        reviewNote: "Outside the issue theme."
    }), {
        status: "rejected",
        reviewNote: "Outside the issue theme."
    });
});

test("Reject missing rejection reason", () => {
    assert.throws(() => validateReview({
        status: "rejected"
    }), invalid);
});

test("Reject blank rejection reason", () => {
    assert.throws(() => validateReview({
        status: "rejected",
        reviewNote: " "
    }), invalid);
});

test("Reject pending review decision", () => {
    assert.throws(() => validateReview({
        status: "pending"
    }), invalid);
});

test("Reject oversized review note", () => {
    assert.throws(() => validateReview({
        status: "approved",
        reviewNote: "a".repeat(1001)
    }), invalid);
});

test("Reject injected reviewer", () => {
    assert.throws(() => validateReview({
        status: "approved",
        reviewedBy: "1"
    }), invalid);
});

test("Accept optional status filter", () => {
    assert.equal(validateStatus(), null);
});

for (const status of [
    "pending",
    "approved",
    "rejected"
]) {
    test("Accept status filter " + status, () => {
        assert.equal(validateStatus(status), status);
    });
}

test("Reject invalid status filter", () => {
    assert.throws(() => validateStatus("published"), invalid);
});

test("Accept default placement order", () => {
    assert.deepEqual(validatePlacement({}), {
        displayOrder: 0
    });
});

test("Accept explicit placement order", () => {
    assert.deepEqual(validatePlacement({
        displayOrder: 5
    }), {
        displayOrder: 5
    });
});

for (const displayOrder of [-1, 1.5, 100001, "2"]) {
    test("Reject placement order " + displayOrder, () => {
        assert.throws(() => validatePlacement({
            displayOrder
        }), invalid);
    });
}

test("Reject placement content override", () => {
    assert.throws(() => validatePlacement({
        content: "Modified member contribution"
    }), invalid);
});
