"use strict";

const SORT_OPTIONS = new Set([
    "newest",
    "oldest",
    "title_asc",
    "title_desc",
    "author_asc"
]);

function invalid() {
    const error = new Error("Invalid book input.");
    error.code = "INVALID_BOOK_INPUT";
    throw error;
}

function checkKeys(value, allowed) {
    if (!value || typeof value !== "object" ||
        Array.isArray(value)) {
        invalid();
    }

    for (const key of Object.keys(value)) {
        if (!allowed.includes(key)) {
            invalid();
        }
    }
}

function validateId(value) {
    if (typeof value === "number") {
        if (!Number.isSafeInteger(value)) invalid();
        value = String(value);
    }

    if (typeof value !== "string" ||
        !/^[1-9][0-9]{0,19}$/.test(value) ||
        BigInt(value) > 18446744073709551615n) {
        invalid();
    }

    return value;
}

function cleanText(value, max, required = false) {
    if (value === undefined || value === null) {
        if (required) invalid();
        return null;
    }

    if (typeof value !== "string") invalid();

    const result = value.trim();

    if (!result || result.length > max ||
        /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/.test(result)) {
        invalid();
    }

    return result;
}

function validateDate(value) {
    if (value === undefined || value === null) {
        return null;
    }

    if (typeof value !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
        Number(value.slice(0, 4)) < 1000) {
        invalid();
    }

    const date = new Date(value + "T00:00:00Z");

    if (Number.isNaN(date.getTime()) ||
        date.toISOString().slice(0, 10) !== value) {
        invalid();
    }

    return value;
}

function validateCoverUrl(value) {
    const text = cleanText(value, 2048);

    if (text === null) return null;

    if (/\s/.test(text)) invalid();

    let url;

    try {
        url = new URL(text);
    } catch {
        invalid();
    }

    if (url.protocol !== "https:" ||
        url.username || url.password) {
        invalid();
    }

    return text;
}

function validatePageCount(value) {
    if (value === undefined || value === null) {
        return null;
    }

    if (!Number.isInteger(value) ||
        value < 1 || value > 4294967295) {
        invalid();
    }

    return value;
}

function validateBook(body) {
    checkKeys(body, [
        "category_id",
        "title",
        "author",
        "isbn",
        "description",
        "publisher",
        "publication_date",
        "cover_image_url",
        "page_count"
    ]);

    return {
        category_id: body.category_id == null
            ? null
            : validateId(body.category_id),

        title: cleanText(body.title, 255, true),
        author: cleanText(body.author, 255, true),
        isbn: cleanText(body.isbn, 20),
        description: cleanText(body.description, 10000),
        publisher: cleanText(body.publisher, 255),
        publication_date: validateDate(body.publication_date),
        cover_image_url: validateCoverUrl(body.cover_image_url),
        page_count: validatePageCount(body.page_count)
    };
}

function validateFilters(query = {}, searchRequired = false) {
    checkKeys(query, [
        "q",
        "categoryId",
        "sortBy",
        "page"
    ]);

    const searchTerm = cleanText(
        query.q,
        200,
        searchRequired
    );

    const sortBy = query.sortBy === undefined
        ? (searchRequired ? "title_asc" : "newest")
        : query.sortBy;

    if (!SORT_OPTIONS.has(sortBy)) invalid();

    const page = query.page === undefined
        ? "1"
        : query.page;

    if (typeof page !== "string" ||
        !/^[1-9][0-9]{0,3}$/.test(page)) {
        invalid();
    }

    return {
        searchTerm,
        categoryId: query.categoryId === undefined
            ? undefined
            : validateId(query.categoryId),
        sortBy,
        page: Number(page)
    };
}

module.exports = {
    validateId,
    validateBook,
    validateFilters
};
