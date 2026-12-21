"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
    validateSubmission,
    validateModeration,
    validateReport,
    validateReportResolution,
    validateContribution,
    validatePublicationFilters
} = require("../validators/storyPublicationValidator");

test("Publication validator: default permissions", () => {
    assert.deepEqual(validateSubmission({}), {
        allowReaderBranching: false,
        allowContributions: false
    });
});

test("Publication validator: accepts permissions", () => {
    assert.deepEqual(validateSubmission({
        allowReaderBranching: true,
        allowContributions: true
    }), {
        allowReaderBranching: true,
        allowContributions: true
    });
});

test("Publication validator: rejects invalid permission", () => {
    assert.equal(validateSubmission({
        allowReaderBranching: "true"
    }), null);
});

test("Publication validator: rejects injected status", () => {
    assert.equal(validateSubmission({
        status: "published"
    }), null);
});

test("Publication validator: rejects injected identity", () => {
    assert.equal(validateSubmission({
        userId: "1"
    }), null);
});

test("Publication validator: moderator recommendation", () => {
    assert.deepEqual(validateModeration({
        action: "recommend_approval",
        reason: "  Suitable content  "
    }, "moderator"), {
        action: "recommend_approval",
        reason: "Suitable content"
    });
});

test("Publication validator: moderator cannot approve", () => {
    assert.equal(validateModeration({
        action: "approve",
        reason: "Approved"
    }, "moderator"), null);
});

test("Publication validator: admin can approve", () => {
    assert.equal(validateModeration({
        action: "approve",
        reason: "Approved"
    }, "admin").action, "approve");
});

test("Publication validator: ordinary user cannot moderate", () => {
    assert.equal(validateModeration({
        action: "recommend_approval",
        reason: "Approved"
    }, "user"), null);
});

test("Publication validator: reason required", () => {
    assert.equal(validateModeration({
        action: "reject",
        reason: "   "
    }, "admin"), null);
});

test("Publication validator: rejects oversized reason", () => {
    assert.equal(validateModeration({
        action: "reject",
        reason: "a".repeat(1001)
    }, "admin"), null);
});

test("Publication validator: accepts report", () => {
    assert.deepEqual(validateReport({
        category: "copyright",
        description: "Possible copyright issue"
    }), {
        category: "copyright",
        description: "Possible copyright issue"
    });
});

test("Publication validator: report description optional", () => {
    assert.deepEqual(validateReport({
        category: "spam"
    }), {
        category: "spam",
        description: null
    });
});

test("Publication validator: rejects unknown report category", () => {
    assert.equal(validateReport({
        category: "invalid"
    }), null);
});

test("Publication validator: rejects oversized report", () => {
    assert.equal(validateReport({
        category: "other",
        description: "a".repeat(2001)
    }), null);
});

test("Publication validator: accepts report resolution", () => {
    assert.deepEqual(validateReportResolution({
        status: "resolved",
        reason: "Reviewed and resolved"
    }), {
        status: "resolved",
        reason: "Reviewed and resolved"
    });
});

test("Publication validator: rejects invalid resolution", () => {
    assert.equal(validateReportResolution({
        status: "pending",
        reason: "Invalid"
    }), null);
});

test("Publication validator: accepts contribution", () => {
    assert.deepEqual(validateContribution({
        parentSnapshotId: "1",
        contributionType: "alternative_ending",
        title: "New Ending",
        content: "A different ending."
    }), {
        parentSnapshotId: "1",
        contributionType: "alternative_ending",
        title: "New Ending",
        content: "A different ending."
    });
});

test("Publication validator: rejects invalid parent", () => {
    assert.equal(validateContribution({
        parentSnapshotId: "0",
        contributionType: "continuation",
        title: "Chapter",
        content: "New content"
    }), null);
});

test("Publication validator: rejects blank content", () => {
    assert.equal(validateContribution({
        parentSnapshotId: "1",
        contributionType: "continuation",
        title: "Chapter",
        content: " "
    }), null);
});

test("Publication validator: rejects injected contribution status", () => {
    assert.equal(validateContribution({
        parentSnapshotId: "1",
        contributionType: "continuation",
        title: "Chapter",
        content: "New content",
        status: "accepted"
    }), null);
});

test("Publication validator: default filters", () => {
    assert.deepEqual(validatePublicationFilters({}), {
        page: 1,
        status: null
    });
});

test("Publication validator: valid filters", () => {
    assert.deepEqual(validatePublicationFilters({
        page: "2",
        status: "pending_review"
    }), {
        page: 2,
        status: "pending_review"
    });
});

test("Publication validator: invalid filters", () => {
    for (const query of [
        { page: "0" },
        { status: "approved" },
        { userId: "1" }
    ]) {
        assert.equal(
            validatePublicationFilters(query),
            null
        );
    }
});

