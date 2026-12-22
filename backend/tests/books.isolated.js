"use strict";

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

assert.equal(process.env.NODE_ENV, "test");
assert.equal(process.env.DB_NAME, "prologue_test_db");
assert.equal(process.env.DB_USER, "prologue_test_app");
assert.equal(process.env.DB_HOST, "localhost");

const pool = require("../config/db");
const app = require("../server");

const { createSession } = require("../models/sessionModel");
const { generateToken } = require("../utils/tokenUtils");
const { COOKIE_NAME } = require("../utils/cookieUtils");

const suffix = crypto.randomBytes(8).toString("hex");
const prefix = "BookTest-" + suffix;
const passwordHash = "unused-test-password-hash";

const users = [];
let safeDatabase = false;
let server;
let baseUrl;
let adminCookie;
let userCookie;
let moderatorCookie;
let bookId;

const book = {
    title: prefix + " Original",
    author: "Integration Test Author",
    isbn: "ISBN-" + suffix.slice(0, 14),
    description: "Temporary integration test book.",
    publisher: "Test Publisher",
    publication_date: "2024-02-29",
    cover_image_url: "https://example.com/book.jpg",
    page_count: 250
};

async function createUser(role) {
    const username = "bkt_" + role + "_" + suffix;
    const email = username + "@example.invalid";

    await pool.execute(`
        INSERT INTO users (
            role_id,
            full_name,
            username,
            email,
            password_hash,
            email_verified_at,
            status
        )
        VALUES (
            (SELECT id FROM roles WHERE name = ?),
            ?, ?, ?, ?,
            UTC_TIMESTAMP(),
            'active'
        )
    `, [
        role,
        "Books Integration Test",
        username,
        email,
        passwordHash
    ]);

    const [[row]] = await pool.execute(`
        SELECT CAST(id AS CHAR) AS id
        FROM users
        WHERE username = ?
    `, [username]);

    users.push(row.id);

    const sid = await createSession(
        row.id,
        passwordHash,
        "Books integration test",
        email
    );

    assert.ok(sid);

    return COOKIE_NAME + "=" +
        generateToken(row.id, sid);
}

async function request(
    path,
    method = "GET",
    cookie,
    body,
    origin = process.env.FRONTEND_URL
) {
    const headers = {};

    if (cookie) headers.Cookie = cookie;
    if (origin) headers.Origin = origin;

    if (body !== undefined) {
        headers["Content-Type"] = "application/json";
    }

    const response = await fetch(baseUrl + path, {
        method,
        headers,
        body: body === undefined
            ? undefined
            : JSON.stringify(body),
        redirect: "manual",
        signal: AbortSignal.timeout(10000)
    });

    return {
        status: response.status,
        headers: response.headers,
        body: await response.json()
    };
}

before(async () => {
    const [[identity]] = await pool.query(
        "SELECT DATABASE() AS db, CURRENT_USER() AS account"
    );

    assert.equal(identity.db, "prologue_test_db");
    assert.equal(
        identity.account,
        "prologue_test_app@localhost"
    );

    safeDatabase = true;

    adminCookie = await createUser("admin");
    userCookie = await createUser("user");
    moderatorCookie = await createUser("moderator");

    await new Promise((resolve, reject) => {
        server = app.listen(0, "127.0.0.1", resolve);
        server.once("error", reject);
    });

    baseUrl = "http://127.0.0.1:" +
        server.address().port;
});

after(async () => {
    try {
        if (server) {
            await new Promise(resolve => {
                server.close(resolve);
                server.closeAllConnections();
            });
        }

        if (safeDatabase) {
            await pool.execute(`
                DELETE FROM books
                WHERE title LIKE ?
            `, [prefix + "%"]);

            for (const id of users) {
                await pool.execute(
                    "DELETE FROM user_sessions WHERE user_id = ?",
                    [id]
                );

                await pool.execute(
                    "DELETE FROM users WHERE id = ?",
                    [id]
                );
            }

            console.log("Temporary Books fixtures removed.");
        }
    } finally {
        await pool.end();
    }
});

test("Guest cannot create books", async () => {
    const result = await request(
        "/api/books", "POST", null, book
    );

    assert.equal(result.status, 401);
});

test("Ordinary user cannot create books", async () => {
    const result = await request(
        "/api/books", "POST", userCookie, book
    );

    assert.equal(result.status, 403);
});

test("Moderator cannot create books", async () => {
    const result = await request(
        "/api/books", "POST", moderatorCookie, book
    );

    assert.equal(result.status, 403);
});

test("Cross-origin book creation is rejected", async () => {
    const result = await request(
        "/api/books",
        "POST",
        adminCookie,
        book,
        "https://example.invalid"
    );

    assert.equal(result.status, 403);
});

test("Administrator cannot inject unexpected fields", async () => {
    const result = await request(
        "/api/books",
        "POST",
        adminCookie,
        { ...book, is_active: 0 }
    );

    assert.equal(result.status, 400);
});

test("Administrator can create a book", async () => {
    const result = await request(
        "/api/books", "POST", adminCookie, book
    );

    assert.equal(
        result.status,
        201,
        JSON.stringify(result.body)
    );

    assert.equal(result.body.success, true);

    const [[row]] = await pool.execute(`
        SELECT CAST(id AS CHAR) AS id
        FROM books
        WHERE isbn = ?
    `, [book.isbn]);

    assert.ok(row);

    bookId = row.id;

    assert.equal(
        String(result.body.data.id),
        bookId
    );
});

test("Duplicate ISBN is rejected", async () => {
    const result = await request(
        "/api/books",
        "POST",
        adminCookie,
        { ...book, title: prefix + " Duplicate" }
    );

    assert.equal(result.status, 409);
});

test("Invalid category is rejected", async () => {
    const result = await request(
        "/api/books",
        "POST",
        adminCookie,
        {
            ...book,
            isbn: suffix + "x",
            category_id: "18446744073709551615"
        }
    );

    assert.equal(result.status, 400);
});

test("Public user can view book details", async () => {
    const result = await request(
        "/api/books/" + bookId
    );

    assert.equal(result.status, 200);
    assert.equal(result.body.data.title, book.title);
    assert.equal(
        result.headers.get("cache-control"),
        "no-store"
    );
});

test("Search by title finds the book", async () => {
    const result = await request(
        "/api/books/search?q=" +
        encodeURIComponent(prefix)
    );

    assert.equal(result.status, 200);
    assert.equal(result.body.data.length, 1);
    assert.equal(result.body.data[0].title, book.title);
});

test("Search by ISBN finds the book", async () => {
    const result = await request(
        "/api/books/search?q=" + book.isbn
    );

    assert.equal(result.status, 200);
    assert.equal(result.body.data.length, 1);
});

test("SQL injection search is harmless", async () => {
    const result = await request(
        "/api/books/search?q=" +
        encodeURIComponent("' OR 1=1 --")
    );

    assert.equal(result.status, 200);
    assert.equal(result.body.data.length, 0);
});

test("Search wildcard is treated literally", async () => {
    const result = await request(
        "/api/books/search?q=" +
        encodeURIComponent(prefix + "%")
    );

    assert.equal(result.status, 200);
    assert.equal(result.body.data.length, 0);
});

test("Ordinary user cannot update books", async () => {
    const result = await request(
        "/api/books/" + bookId,
        "PUT",
        userCookie,
        book
    );

    assert.equal(result.status, 403);
});

test("Administrator can update book details", async () => {
    const result = await request(
        "/api/books/" + bookId,
        "PUT",
        adminCookie,
        {
            ...book,
            title: prefix + " Updated",
            page_count: 300
        }
    );

    assert.equal(
        result.status,
        200,
        JSON.stringify(result.body)
    );

    const details = await request(
        "/api/books/" + bookId
    );

    assert.equal(
        details.body.data.title,
        prefix + " Updated"
    );

    assert.equal(
        Number(details.body.data.page_count),
        300
    );
});

test("Pagination returns twenty books per page", async () => {
    for (let i = 1; i <= 21; i++) {
        const result = await request(
            "/api/books",
            "POST",
            adminCookie,
            {
                title: prefix + " Page " +
                    String(i).padStart(2, "0"),
                author: book.author
            }
        );

        assert.equal(
            result.status,
            201,
            JSON.stringify(result.body)
        );
    }

    const url = "/api/books/search?q=" +
        encodeURIComponent(prefix) +
        "&sortBy=title_asc";

    const first = await request(url + "&page=1");
    const second = await request(url + "&page=2");

    assert.equal(first.status, 200);
    assert.equal(second.status, 200);

    assert.equal(first.body.data.length, 20);
    assert.equal(second.body.data.length, 2);

    assert.equal(
        first.body.pagination.hasNextPage,
        true
    );

    assert.equal(
        second.body.pagination.hasNextPage,
        false
    );

    const titles = [
        ...first.body.data,
        ...second.body.data
    ].map(row => row.title);

    assert.equal(new Set(titles).size, 22);
});

test("Ordinary user cannot deactivate books", async () => {
    const result = await request(
        "/api/books/" + bookId + "/deactivate",
        "PATCH",
        userCookie
    );

    assert.equal(result.status, 403);
});

test("Administrator can deactivate a book", async () => {
    const result = await request(
        "/api/books/" + bookId + "/deactivate",
        "PATCH",
        adminCookie
    );

    assert.equal(
        result.status,
        200,
        JSON.stringify(result.body)
    );
});

test("Deactivated book is hidden from public details", async () => {
    const result = await request(
        "/api/books/" + bookId
    );

    assert.equal(result.status, 404);
});

test("Deactivated book is excluded from search", async () => {
    const result = await request(
        "/api/books/search?q=" + book.isbn
    );

    assert.equal(result.status, 200);
    assert.equal(result.body.data.length, 0);
});

test("Repeated deactivation is rejected", async () => {
    const result = await request(
        "/api/books/" + bookId + "/deactivate",
        "PATCH",
        adminCookie
    );

    assert.equal(result.status, 404);
});

test("Deactivated book cannot be edited", async () => {
    const result = await request(
        "/api/books/" + bookId,
        "PUT",
        adminCookie,
        book
    );

    assert.equal(result.status, 404);
});
