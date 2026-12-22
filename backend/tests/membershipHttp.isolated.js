const {
    test,
    before,
    after
} = require("node:test");

const assert = require("node:assert/strict");

assert.equal(process.env.NODE_ENV, "test");
assert.equal(process.env.DB_NAME, "prologue_test_db");
assert.equal(process.env.DB_USER, "prologue_test_app");
assert.equal(process.env.DB_HOST, "localhost");

process.env.ENABLE_ACCOUNT_CLEANUP = "false";
process.env.ENABLE_MEDIA_CLEANUP = "false";
process.env.ENABLE_NEWSPAPER_SCHEDULER = "false";

const pool = require("../config/db");
const app = require("../server");

let server;
let baseUrl;

before(async () => {
    const [[identity]] = await pool.query(
        `SELECT DATABASE() AS db,
                CURRENT_USER() AS account`
    );

    assert.equal(identity.db, "prologue_test_db");

    assert.equal(
        identity.account,
        "prologue_test_app@localhost"
    );

    await new Promise((resolve, reject) => {
        server = app.listen(
            0,
            "127.0.0.1",
            resolve
        );

        server.once("error", reject);
    });

    baseUrl =
        "http://127.0.0.1:" +
        server.address().port +
        "/api/membership";
});

after(async () => {
    try {
        if (server) {
            await new Promise((resolve, reject) => {
                server.close(error => {
                    if (error) reject(error);
                    else resolve();
                });

                server.closeAllConnections();
            });
        }
    } finally {
        await pool.end();
    }
});

async function request(path, method = "GET", body) {
    const response = await fetch(baseUrl + path, {
        method,
        headers: {
            Origin: process.env.FRONTEND_URL,
            "Content-Type": "application/json"
        },
        body: body === undefined
            ? undefined
            : JSON.stringify(body),
        redirect: "manual",
        signal: AbortSignal.timeout(10000)
    });

    return {
        status: response.status,
        cache: response.headers.get("cache-control"),
        body: await response.json()
    };
}

test("Public membership plans are accessible", async () => {
    const result = await request("/plans");

    assert.equal(result.status, 200);
    assert.equal(result.body.success, true);
    assert.ok(Array.isArray(result.body.data));
});

test("Public plans contain only active plans", async () => {
    const result = await request("/plans");

    assert.equal(result.status, 200);

    for (const plan of result.body.data) {
        assert.equal(Boolean(plan.isActive), true);
    }
});

test("Membership responses prevent caching", async () => {
    const result = await request("/plans");

    assert.equal(result.cache, "no-store");
});

test("Guest cannot register membership", async () => {
    const result = await request(
        "/register",
        "POST",
        {}
    );

    assert.equal(result.status, 401);
});

test("Guest cannot view private membership", async () => {
    const result = await request("/me");

    assert.equal(result.status, 401);
});

test("Guest cannot access administrator plans", async () => {
    const result = await request("/admin/plans");

    assert.equal(result.status, 401);
});

test("Guest cannot create membership plan", async () => {
    const result = await request(
        "/admin/plans",
        "POST",
        {}
    );

    assert.equal(result.status, 401);
});

test("Guest cannot update membership plan", async () => {
    const result = await request(
        "/admin/plans/1",
        "PUT",
        {}
    );

    assert.equal(result.status, 401);
});

test("Unconfigured terms prevent registration readiness", async () => {
    const previous =
        process.env.MEMBERSHIP_TERMS_VERSION;

    try {
        delete process.env.MEMBERSHIP_TERMS_VERSION;

        const result = await request("/terms-version");

        assert.equal(result.status, 503);

        assert.equal(
            result.body.code,
            "MEMBERSHIP_TERMS_NOT_CONFIGURED"
        );
    } finally {
        if (previous !== undefined) {
            process.env.MEMBERSHIP_TERMS_VERSION =
                previous;
        }
    }
});

test("Configured terms version is available", async () => {
    const previous =
        process.env.MEMBERSHIP_TERMS_VERSION;

    try {
        process.env.MEMBERSHIP_TERMS_VERSION =
            "test-version";

        const result = await request("/terms-version");

        assert.equal(result.status, 200);

        assert.equal(
            result.body.data.termsVersion,
            "test-version"
        );
    } finally {
        if (previous === undefined) {
            delete process.env.MEMBERSHIP_TERMS_VERSION;
        } else {
            process.env.MEMBERSHIP_TERMS_VERSION =
                previous;
        }
    }
});
