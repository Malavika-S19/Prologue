const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

if (
    process.env.NODE_ENV !== "test" ||
    process.env.DB_HOST !== "localhost" ||
    process.env.DB_NAME !== "prologue_test_db" ||
    process.env.DB_USER !== "prologue_test_app"
) {
    throw new Error("Tests require the isolated test database.");
}

process.env.EMAIL_MODE = "test";
process.env.ENABLE_ACCOUNT_CLEANUP = "false";
process.env.ENABLE_PERMANENT_DELETION = "false";
process.env.ENABLE_MEDIA_CLEANUP = "false";

const pool = require("../config/db");
const emailService = require("../services/emailService");

const capturedEmails = [];
const originalSend = emailService.sendOTPEmail;

emailService.sendOTPEmail = async (email, otp, purpose) => {
    const result = await originalSend(email, otp, purpose);
    capturedEmails.push({ email, otp, purpose });
    return result;
};

const app = require("../server");

const unique = crypto.randomBytes(6).toString("hex");

const account = {
    full_name: "Temporary Picture Test User",
    username: "pictest_" + unique,
    email: "pictest_" + unique + "@example.com",
    password: "TestPassword@123",
    confirm_password: "TestPassword@123"
};

let server;
let baseURL;
let cookie;

async function request(method, path, body, sessionCookie) {
    const headers = {
        "Content-Type": "application/json",
        Origin: process.env.FRONTEND_URL
    };

    if (sessionCookie) {
        headers.Cookie = sessionCookie;
    }

    const response = await fetch(baseURL + path, {
        method,
        headers,
        body: body === undefined
            ? undefined
            : JSON.stringify(body)
    });

    return {
        status: response.status,
        body: await response.json(),
        cookie: response.headers.get("set-cookie")
    };
}

before(async () => {
    const [identity] = await pool.query(
        "SELECT DATABASE() AS db, CURRENT_USER() AS account"
    );

    assert.equal(identity[0].db, "prologue_test_db");
    assert.equal(
        identity[0].account,
        "prologue_test_app@localhost"
    );
    server = app.listen(0, "127.0.0.1");

    await new Promise((resolve, reject) => {
        server.once("listening", resolve);
        server.once("error", reject);
    });

    baseURL = "http://127.0.0.1:" + server.address().port;

    const registration = await request(
        "POST", "/api/auth/register", account
    );

    assert.equal(registration.status, 201);

    const verification = capturedEmails.find(
        item => item.email === account.email &&
                item.purpose === "email_verification"
    );

    assert.ok(verification, "Expected simulated verification OTP");

    const verified = await request(
        "POST",
        "/api/auth/verify-email",
        {
            email: account.email,
            otp: verification.otp
        }
    );

    assert.equal(verified.status, 200);

    const login = await request(
        "POST",
        "/api/auth/login",
        {
            identifier: account.email,
            password: account.password
        }
    );

    assert.equal(login.status, 200);
    assert.ok(login.cookie);

    cookie = login.cookie.split(";")[0];
});

after(async () => {
    try {
        if (server) {
            await new Promise(resolve => server.close(resolve));
        }

        await pool.execute(
            "DELETE FROM users WHERE email = ?",
            [account.email]
        );

    } finally {
        emailService.sendOTPEmail = originalSend;
        await pool.end();
    }
});


const sharp = require("sharp");
const storageService = require("../services/storageService");

const originalUpload = storageService.uploadImage;
const originalDelete = storageService.deleteImage;

const simulatedImages = new Map();

let firstPublicId;
let secondPublicId;
let imageBuffer;

storageService.uploadImage = async (buffer, folder) => {

    assert.equal(folder, "profile-pictures");

    const metadata = await sharp(buffer).metadata();

    assert.equal(metadata.format, "webp");
    assert.equal(metadata.width, 400);
    assert.equal(metadata.height, 400);

    const publicId =
        "prologue/profile-pictures/" +
        crypto.randomUUID();

    const url =
        "https://example.com/" + publicId + ".webp";

    simulatedImages.set(publicId, url);

    return {
        url,
        public_id: publicId,
        width: 400,
        height: 400,
        format: "webp"
    };
};

storageService.deleteImage = async (publicId) => {
    simulatedImages.delete(publicId);
    return true;
};

after(() => {
    storageService.uploadImage = originalUpload;
    storageService.deleteImage = originalDelete;
    simulatedImages.clear();
});

async function uploadPicture(
    buffer,
    type = "image/png",
    sessionCookie = cookie,
    field = "profile_picture"
) {

    const form = new FormData();

    form.append(
        field,
        new Blob([buffer], { type }),
        "picture"
    );

    const headers = {
        Origin: process.env.FRONTEND_URL
    };

    if (sessionCookie) {
        headers.Cookie = sessionCookie;
    }

    const response = await fetch(
        baseURL + "/api/profiles/me/picture",
        {
            method: "POST",
            headers,
            body: form
        }
    );

    return {
        status: response.status,
        body: await response.json()
    };
}

test("Complete profile picture API workflow", async (t) => {

    imageBuffer = await sharp({
        create: {
            width: 800,
            height: 600,
            channels: 3,
            background: "brown"
        }
    }).png().toBuffer();

    await t.test("Default picture is null", async () => {

        const result = await request(
            "GET",
            "/api/profiles/me/picture",
            undefined,
            cookie
        );

        assert.equal(result.status, 200);
        assert.equal(result.body.profile_picture_url, null);
    });

    await t.test("Reject unauthenticated picture access", async () => {

        const result = await request(
            "GET", "/api/profiles/me/picture"
        );

        assert.equal(result.status, 401);
    });

    await t.test("Reject unauthenticated upload", async () => {

        const result = await uploadPicture(
            imageBuffer,
            "image/png",
            null
        );

        assert.equal(result.status, 401);
    });

    await t.test("Reject unsupported file type", async () => {

        const result = await uploadPicture(
            Buffer.from("Not an image"),
            "text/plain"
        );

        assert.equal(result.status, 400);
    });

    await t.test("Reject corrupted image", async () => {

        const result = await uploadPicture(
            Buffer.from("Fake PNG"),
            "image/png"
        );

        assert.equal(result.status, 400);
    });

    await t.test("Reject oversized image", async () => {

        const result = await uploadPicture(
            Buffer.alloc(5 * 1024 * 1024 + 1),
            "image/png"
        );

        assert.equal(result.status, 413);
    });

    await t.test("Reject unexpected upload field", async () => {

        const result = await uploadPicture(
            imageBuffer,
            "image/png",
            cookie,
            "wrong_field"
        );

        assert.equal(result.status, 400);
    });

    await t.test("Upload first profile picture", async () => {

        const result = await uploadPicture(imageBuffer);

        assert.equal(result.status, 200);
        assert.ok(result.body.profile_picture_url);
        assert.equal(result.body.cleanup_pending, false);
        assert.equal(result.body.profile_picture_public_id, undefined);

        assert.equal(simulatedImages.size, 1);

        firstPublicId = [...simulatedImages.keys()][0];

        assert.equal(
            result.body.profile_picture_url,
            simulatedImages.get(firstPublicId)
        );
    });

    await t.test("Picture is saved in profile", async () => {

        const result = await request(
            "GET",
            "/api/profiles/me",
            undefined,
            cookie
        );

        assert.equal(result.status, 200);

        assert.equal(
            result.body.profile.profile_picture_url,
            simulatedImages.get(firstPublicId)
        );
    });

    await t.test("Replace picture and delete old image", async () => {

        const result = await uploadPicture(imageBuffer);

        assert.equal(result.status, 200);
        assert.equal(result.body.cleanup_pending, false);
        assert.equal(simulatedImages.size, 1);
        assert.equal(simulatedImages.has(firstPublicId), false);

        secondPublicId = [...simulatedImages.keys()][0];

        assert.notEqual(firstPublicId, secondPublicId);
    });

    await t.test("Remove picture and restore default", async () => {

        const result = await request(
            "DELETE",
            "/api/profiles/me/picture",
            undefined,
            cookie
        );

        assert.equal(result.status, 200);
        assert.equal(result.body.profile_picture_url, null);
        assert.equal(result.body.cleanup_pending, false);
        assert.equal(simulatedImages.size, 0);
    });

    await t.test("Verify picture removal persisted", async () => {

        const result = await request(
            "GET",
            "/api/profiles/me/picture",
            undefined,
            cookie
        );

        assert.equal(result.status, 200);
        assert.equal(result.body.profile_picture_url, null);
    });

    await t.test("Reject unauthenticated removal", async () => {

        const result = await request(
            "DELETE",
            "/api/profiles/me/picture"
        );

        assert.equal(result.status, 401);
    });

    await t.test("Reject upload when storage is unavailable", async () => {

        const simulatedUpload = storageService.uploadImage;

        storageService.uploadImage = async () => {
            const error = new Error("Storage unavailable");
            error.code = "STORAGE_NOT_CONFIGURED";
            throw error;
        };

        try {
            const result = await uploadPicture(imageBuffer);

            assert.equal(result.status, 503);

        } finally {
            storageService.uploadImage = simulatedUpload;
        }
    });

});
