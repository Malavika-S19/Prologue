function invalid() {
    throw Object.assign(
        new Error("Invalid membership management input"),
        { code: "INVALID_MEMBERSHIP_INPUT" }
    );
}

function validatePage(value = "1") {
    if (
        typeof value !== "string" ||
        !/^[1-9][0-9]{0,3}$/.test(value)
    ) {
        invalid();
    }

    return Number(value);
}

function validateFilters(input) {
    if (
        !input ||
        typeof input !== "object" ||
        Array.isArray(input) ||
        Object.keys(input).some(
            key => !["page", "status"].includes(key)
        )
    ) {
        invalid();
    }

    if (
        input.status !== undefined &&
        ![
            "pending",
            "active",
            "expired",
            "suspended"
        ].includes(input.status)
    ) {
        invalid();
    }

    return {
        page: validatePage(input.page),
        status: input.status || null
    };
}

function validateStatusAction(input) {
    if (
        !input ||
        typeof input !== "object" ||
        Array.isArray(input) ||
        Object.keys(input).length !== 1 ||
        !["suspend", "restore"].includes(input.action)
    ) {
        invalid();
    }

    return input.action;
}

module.exports = {
    validatePage,
    validateFilters,
    validateStatusAction
};
