"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");

const {
    validateId,
    validateBook,
    validateFilters
} = require("../validators/bookValidator");

const validBook = {
    title: "Test Book",
    author: "Test Author"
};

test("Accept required book fields", () => {
    const result = validateBook(validBook);

    assert.equal(result.title, "Test Book");
    assert.equal(result.author, "Test Author");
    assert.equal(result.category_id, null);
});

test("Accept complete book details", () => {
    const input = {
        title: " Test Book ",
        author: " Test Author ",
        category_id: "1",
        isbn: "9780547928227",
        description: "A test description",
        publisher: "Test Publisher",
        publication_date: "2024-02-29",
        cover_image_url: "https://example.com/book.jpg",
        page_count: 310
    };

    const result = validateBook(input);

    assert.equal(result.title, "Test Book");
    assert.equal(result.page_count, 310);
    assert.equal(result.publication_date, "2024-02-29");
});

const invalidBooks = [
    null,
    [],
    {},
    { ...validBook, title: "" },
    { ...validBook, author: " " },
    { ...validBook, title: 123 },
    { ...validBook, title: "a".repeat(256) },
    { ...validBook, author: "a".repeat(256) },
    { ...validBook, isbn: "a".repeat(21) },
    { ...validBook, category_id: "0" },
    { ...validBook, category_id: "-1" },
    { ...validBook, page_count: 0 },
    { ...validBook, page_count: -1 },
    { ...validBook, page_count: 1.5 },
    { ...validBook, page_count: "100" },
    { ...validBook, page_count: 4294967296 },
    { ...validBook, publication_date: "2025-02-29" },
    { ...validBook, publication_date: "2026-13-01" },
    { ...validBook, publication_date: "not-a-date" },
    { ...validBook, cover_image_url: "javascript:alert(1)" },
    { ...validBook, cover_image_url: "http://example.com/a" },
    { ...validBook, cover_image_url: "https://a:b@example.com" },
    { ...validBook, cover_image_url: "invalid" },
    { ...validBook, description: "a".repeat(10001) },
    { ...validBook, is_active: 1 },
    { ...validBook, user_id: "1" },
    { ...validBook, role: "admin" }
];

invalidBooks.forEach((input, index) => {
    test("Reject invalid book " + (index + 1), () => {
        assert.throws(
            () => validateBook(input),
            { code: "INVALID_BOOK_INPUT" }
        );
    });
});

test("Default book filters", () => {
    assert.deepEqual(validateFilters(), {
        searchTerm: null,
        categoryId: undefined,
        sortBy: "newest",
        page: 1
    });
});

test("Accept search and pagination", () => {
    const result = validateFilters({
        q: "  Hobbit  ",
        categoryId: "2",
        sortBy: "title_asc",
        page: "3"
    });

    assert.equal(result.searchTerm, "Hobbit");
    assert.equal(result.categoryId, "2");
    assert.equal(result.page, 3);
});

test("Search requires a keyword", () => {
    assert.throws(
        () => validateFilters({}, true),
        { code: "INVALID_BOOK_INPUT" }
    );
});

test("Search uses alphabetical sorting by default", () => {
    assert.equal(
        validateFilters({ q: "Book" }, true).sortBy,
        "title_asc"
    );
});

const invalidFilters = [
    { page: "0" },
    { page: "01" },
    { page: "-1" },
    { page: "10000" },
    { page: "1.5" },
    { page: ["1", "2"] },
    { q: ["one", "two"] },
    { q: "a".repeat(201) },
    { sortBy: "__proto__" },
    { sortBy: "constructor" },
    { sortBy: "DROP TABLE books" },
    { categoryId: "1e2" },
    { categoryId: "0x10" },
    { limit: "100000" },
    { role: "admin" }
];

invalidFilters.forEach((input, index) => {
    test("Reject invalid filter " + (index + 1), () => {
        assert.throws(
            () => validateFilters(input),
            { code: "INVALID_BOOK_INPUT" }
        );
    });
});

test("Accept maximum unsigned BIGINT identifier", () => {
    assert.equal(
        validateId("18446744073709551615"),
        "18446744073709551615"
    );
});

const invalidIds = [
    "18446744073709551616",
    "0",
    "-1",
    "01",
    "1.5",
    "1e2",
    "0x10",
    "",
    null,
    [],
    Number.MAX_SAFE_INTEGER + 1
];

invalidIds.forEach((input, index) => {
    test("Reject invalid ID " + (index + 1), () => {
        assert.throws(
            () => validateId(input),
            { code: "INVALID_BOOK_INPUT" }
        );
    });
});
