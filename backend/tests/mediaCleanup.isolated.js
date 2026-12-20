const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

if (
    process.env.NODE_ENV !== "test" ||
    process.env.DB_NAME !== "prologue_test_db" ||
    process.env.DB_USER !== "prologue_test_app" ||
    process.env.DB_HOST !== "localhost" ||
    !process.env.DB_PASSWORD
) {
    throw new Error("Unsafe test environment.");
}

process.env.ENABLE_ACCOUNT_CLEANUP = "false";
process.env.ENABLE_PERMANENT_DELETION = "false";
process.env.ENABLE_MEDIA_CLEANUP = "false";

const pool = require("../config/db");
const queue = require("../models/mediaCleanupModel");
const storage = require("../services/storageService");
const config = require("../config/cloudinary");
const worker = require("../services/mediaCleanupService");

const originalDelete = storage.deleteImage;
const originalConfigured = config.isCloudinaryConfigured;

const mediaIds = [];
let safeConnection = false;

test.before(async () => {
    const [rows] = await pool.query(
        "SELECT DATABASE() AS db, CURRENT_USER() AS account"
    );

    assert.equal(rows[0].db, "prologue_test_db");
    assert.equal(
        rows[0].account,
        "prologue_test_app@localhost"
    );

    const [existing] = await pool.query(
        "SELECT COUNT(*) AS total FROM media_cleanup_queue"
    );

    assert.equal(
        Number(existing[0].total),
        0,
        "Test queue must be empty before testing"
    );

    safeConnection = true;

    config.isCloudinaryConfigured = () => true;

    storage.deleteImage = async () => true;
});

test.beforeEach(() => {
    process.env.ENABLE_MEDIA_CLEANUP = "false";
    config.isCloudinaryConfigured = () => true;
    storage.deleteImage = async () => true;
});

test.afterEach(async () => {
    process.env.ENABLE_MEDIA_CLEANUP = "false";

    if (safeConnection) {
        for (const publicId of mediaIds) {
            await pool.execute(
                "DELETE FROM media_cleanup_queue WHERE public_id = ?",
                [publicId]
            );
        }

        mediaIds.length = 0;
    }
});

async function createImage() {
    const publicId =
        "prologue/profile-pictures/" +
        crypto.randomUUID();

    mediaIds.push(publicId);

    await queue.enqueueImage(pool, publicId);

    return publicId;
}

async function getImage(publicId) {
    const [rows] = await pool.execute(
        "SELECT * FROM media_cleanup_queue WHERE public_id = ?",
        [publicId]
    );

    return rows[0];
}

test("Disabled worker does not process media", async () => {
    const publicId = await createImage();

    const result = await worker.runMediaCleanup();

    assert.equal(result.status, "disabled");
    assert.equal((await getImage(publicId)).status, "pending");
});

test("Worker rejects missing storage configuration", async () => {
    process.env.ENABLE_MEDIA_CLEANUP = "true";
    config.isCloudinaryConfigured = () => false;

    const result = await worker.runMediaCleanup();

    assert.equal(result.status, "storage_not_configured");
});

test("Image is queued successfully", async () => {
    const publicId = await createImage();
    const row = await getImage(publicId);

    assert.equal(row.status, "pending");
    assert.equal(Number(row.attempts), 0);
});

test("Duplicate media queue entries are prevented", async () => {
    const publicId = await createImage();

    await queue.enqueueImage(pool, publicId);

    const [rows] = await pool.execute(
        "SELECT COUNT(*) AS total FROM media_cleanup_queue WHERE public_id = ?",
        [publicId]
    );

    assert.equal(Number(rows[0].total), 1);
});

test("Invalid media identifier is rejected", async () => {
    await assert.rejects(
        queue.enqueueImage(pool, "invalid-image"),
        /Invalid media public ID/
    );
});

test("Claiming an image creates a lock token", async () => {
    const publicId = await createImage();

    const item = await queue.claimNextImage();

    assert.equal(item.public_id, publicId);
    assert.equal(item.attempts, 1);
    assert.match(item.lock_token, /^[a-f0-9]{64}$/);

    const row = await getImage(publicId);

    assert.equal(row.status, "processing");
});

test("Concurrent workers cannot claim the same image", async () => {
    await createImage();

    const results = await Promise.all([
        queue.claimNextImage(),
        queue.claimNextImage()
    ]);

    assert.equal(results.filter(Boolean).length, 1);
});

test("Incorrect lock token cannot complete an image", async () => {
    const publicId = await createImage();
    const item = await queue.claimNextImage();

    const result = await queue.markCompleted(
        item.id,
        "0".repeat(64)
    );

    assert.equal(result, false);
    assert.equal((await getImage(publicId)).status, "processing");
});

test("Successful media deletion is recorded", async () => {
    const publicId = await createImage();

    process.env.ENABLE_MEDIA_CLEANUP = "true";

    let deletedId = null;

    storage.deleteImage = async (id) => {
        deletedId = id;
        return true;
    };

    const result = await worker.runMediaCleanup();

    assert.equal(result.completed, 1);
    assert.equal(deletedId, publicId);

    const row = await getImage(publicId);

    assert.equal(row.status, "completed");
    assert.equal(row.lock_token, null);
    assert.ok(row.completed_at);
});

test("Failed deletion schedules a retry", async () => {
    const publicId = await createImage();

    process.env.ENABLE_MEDIA_CLEANUP = "true";

    storage.deleteImage = async () => {
        throw new Error("Simulated storage failure");
    };

    const result = await worker.runMediaCleanup();

    assert.equal(result.failed, 1);

    const row = await getImage(publicId);

    assert.equal(row.status, "pending");
    assert.equal(Number(row.attempts), 1);
    assert.equal(row.lock_token, null);
    assert.ok(row.last_error);

    const [timing] = await pool.execute(
        `SELECT next_attempt_at > UTC_TIMESTAMP() AS retry_delayed
         FROM media_cleanup_queue WHERE public_id = ?`,
        [publicId]
    );

    assert.equal(Number(timing[0].retry_delayed), 1);
    assert.equal(await queue.claimNextImage(), null);
});

test("Fifth failed attempt permanently fails the queue item", async () => {
    const publicId = await createImage();

    await pool.execute(
        `UPDATE media_cleanup_queue
         SET attempts = 4 WHERE public_id = ?`,
        [publicId]
    );

    const item = await queue.claimNextImage();

    assert.equal(item.attempts, 5);

    await queue.markFailed(item.id, item.lock_token);

    const row = await getImage(publicId);

    assert.equal(row.status, "failed");
    assert.equal(Number(row.attempts), 5);
    assert.equal(await queue.claimNextImage(), null);
});

test("Stale processing lock can be recovered", async () => {
    const publicId = await createImage();

    const first = await queue.claimNextImage();

    await pool.execute(
        `UPDATE media_cleanup_queue
         SET locked_at = UTC_TIMESTAMP() - INTERVAL 11 MINUTE
         WHERE public_id = ?`,
        [publicId]
    );

    const second = await queue.claimNextImage();

    assert.equal(second.public_id, publicId);
    assert.equal(second.attempts, 2);
    assert.notEqual(second.lock_token, first.lock_token);

    assert.equal(
        await queue.markCompleted(first.id, first.lock_token),
        false
    );

    assert.equal(
        await queue.markCompleted(second.id, second.lock_token),
        true
    );
});

test("Expired fifth-attempt lock becomes failed", async () => {
    const publicId = await createImage();

    await pool.execute(
        `UPDATE media_cleanup_queue
         SET attempts = 4 WHERE public_id = ?`,
        [publicId]
    );

    await queue.claimNextImage();

    await pool.execute(
        `UPDATE media_cleanup_queue
         SET locked_at = UTC_TIMESTAMP() - INTERVAL 11 MINUTE
         WHERE public_id = ?`,
        [publicId]
    );

    assert.equal(await queue.claimNextImage(), null);

    const row = await getImage(publicId);

    assert.equal(row.status, "failed");
    assert.equal(row.lock_token, null);
});

test("Completed images are not processed again", async () => {
    await createImage();

    const item = await queue.claimNextImage();

    await queue.markCompleted(item.id, item.lock_token);

    assert.equal(await queue.claimNextImage(), null);
});

test("Empty queue completes without errors", async () => {
    process.env.ENABLE_MEDIA_CLEANUP = "true";

    const result = await worker.runMediaCleanup();

    assert.equal(result.status, "completed");
    assert.equal(result.processed, 0);
});

test.after(async () => {
    process.env.ENABLE_MEDIA_CLEANUP = "false";

    worker.stopMediaCleanupWorker();

    storage.deleteImage = originalDelete;
    config.isCloudinaryConfigured = originalConfigured;

    await pool.end();
});
