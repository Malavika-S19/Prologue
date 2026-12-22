"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
    validateIssue,
    validateArticle,
    validatePage
} = require("../validators/newspaperValidator");

const issue = {
    title: "Prologue Weekly",
    issueDate: "2026-12-25",
    editorsNote: "Welcome readers."
};

const article = {
    title: "Reading Together",
    content: "A literary article.",
    category: "literary_news",
    authorName: "Prologue Editorial Team",
    displayOrder: 1
};

const invalid = {
    code: "INVALID_NEWSPAPER_INPUT"
};

test("Newspaper accepts valid issue", () => {
    assert.deepEqual(validateIssue(issue), issue);
});

test("Newspaper accepts optional editor note", () => {
    assert.equal(validateIssue({
        title: issue.title,
        issueDate: issue.issueDate
    }).editorsNote, null);
});

for (const value of [
    "",
    "2026-02-30",
    "2026-13-01",
    "2026-2-1",
    "0000-01-01",
    null
]) {
    test("Newspaper rejects date " + value, () => {
        assert.throws(() => validateIssue({
            ...issue,
            issueDate: value
        }), invalid);
    });
}

test("Newspaper rejects empty issue title", () => {
    assert.throws(() => validateIssue({
        ...issue,
        title: " "
    }), invalid);
});

test("Newspaper rejects injected publication status", () => {
    assert.throws(() => validateIssue({
        ...issue,
        status: "published"
    }), invalid);
});

test("Newspaper rejects injected administrator ID", () => {
    assert.throws(() => validateIssue({
        ...issue,
        createdBy: "1"
    }), invalid);
});

test("Newspaper accepts valid article", () => {
    assert.deepEqual(validateArticle(article), article);
});

test("Newspaper rejects invalid article category", () => {
    assert.throws(() => validateArticle({
        ...article,
        category: "unknown"
    }), invalid);
});

test("Newspaper rejects oversized article", () => {
    assert.throws(() => validateArticle({
        ...article,
        content: "a".repeat(15001)
    }), invalid);
});

test("Newspaper rejects empty article", () => {
    assert.throws(() => validateArticle({
        ...article,
        content: ""
    }), invalid);
});

test("Newspaper rejects negative article order", () => {
    assert.throws(() => validateArticle({
        ...article,
        displayOrder: -1
    }), invalid);
});

test("Newspaper rejects injected submission ID", () => {
    assert.throws(() => validateArticle({
        ...article,
        submissionId: "1"
    }), invalid);
});

test("Newspaper accepts default page", () => {
    assert.equal(validatePage(), 1);
});

test("Newspaper accepts valid page", () => {
    assert.equal(validatePage("12"), 12);
});

for (const value of ["0", "-1", "1.5", "10000", "abc"]) {
    test("Newspaper rejects page " + value, () => {
        assert.throws(() => validatePage(value), invalid);
    });
}
