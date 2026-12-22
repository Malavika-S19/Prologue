"use strict";

function invalid() {
    const error = new Error("Invalid administrator input.");
    error.code = "INVALID_ADMIN_INPUT";
    throw error;
}

function validateObject(input, allowed) {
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

function validateFilters(input = {}) {
    validateObject(input, [
        "page",
        "status",
        "role",
        "search"
    ]);

    const page = input.page ?? "1";

    if (
        typeof page !== "string" ||
        !/^[1-9][0-9]{0,3}$/.test(page)
    ) {
        invalid();
    }

    const status = input.status ?? "all";

    if (![
        "all",
        "active",
        "suspended",
        "deactivated"
    ].includes(status)) {
        invalid();
    }

    const role = input.role ?? "all";

    if (![
        "all",
        "user",
        "moderator",
        "admin"
    ].includes(role)) {
        invalid();
    }

    const search = input.search ?? "";

    if (
        typeof search !== "string" ||
        search.length > 100 ||
        /[\x00-\x1F\x7F]/.test(search)
    ) {
        invalid();
    }

    return {
        page: Number(page),
        status,
        role,
        search: search.trim()
    };
}

function validateStatusAction(input) {
    validateObject(input, [
        "action",
        "reason"
    ]);

    if (![
        "suspend",
        "restore"
    ].includes(input.action)) {
        invalid();
    }

    if (
        typeof input.reason !== "string" ||
        !input.reason.trim() ||
        input.reason.trim().length > 500 ||
        /[\x00-\x1F\x7F]/.test(input.reason)
    ) {
        invalid();
    }

    return {
        action: input.action,
        reason: input.reason.trim()
    };
}

module.exports = {
    validateFilters,
    validateStatusAction
};
