const queue = require("../models/mediaCleanupModel");
const storage = require("./storageService");
const cloudinaryConfig = require("../config/cloudinary");

const INTERVAL_MS = 5 * 60 * 1000;
const BATCH_SIZE = 20;

let timer = null;
let running = false;

async function runMediaCleanup() {
    if (process.env.ENABLE_MEDIA_CLEANUP !== "true") {
        return { status: "disabled" };
    }

    if (!cloudinaryConfig.isCloudinaryConfigured()) {
        return { status: "storage_not_configured" };
    }

    if (running) {
        return { status: "already_running" };
    }

    running = true;

    const summary = {
        status: "completed",
        processed: 0,
        completed: 0,
        failed: 0,
        lost_lock: 0
    };

    try {
        for (let i = 0; i < BATCH_SIZE; i++) {
            if (process.env.ENABLE_MEDIA_CLEANUP !== "true") {
                summary.status = "stopped";
                break;
            }

            const item = await queue.claimNextImage();

            if (!item) break;

            summary.processed++;

            try {
                await storage.deleteImage(item.public_id);

            } catch (error) {
                const updated = await queue.markFailed(
                    item.id,
                    item.lock_token
                );

                if (updated) {
                    summary.failed++;
                } else {
                    summary.lost_lock++;
                }

                console.error(
                    "Media cleanup failed:",
                    error.code || error.name
                );

                continue;
            }

            const updated = await queue.markCompleted(
                item.id,
                item.lock_token
            );

            if (updated) {
                summary.completed++;
            } else {
                summary.lost_lock++;
            }
        }

        return summary;

    } finally {
        running = false;
    }
}

function startMediaCleanupWorker() {
    if (
        timer ||
        process.env.ENABLE_MEDIA_CLEANUP !== "true" ||
        !cloudinaryConfig.isCloudinaryConfigured()
    ) {
        return false;
    }

    timer = setInterval(async () => {
        try {
            const result = await runMediaCleanup();

            console.log("Media cleanup worker:", result);

        } catch (error) {
            console.error(
                "Media cleanup worker failed:",
                error.code || error.name
            );
        }
    }, INTERVAL_MS);

    timer.unref();

    return true;
}

function stopMediaCleanupWorker() {
    if (timer) {
        clearInterval(timer);
        timer = null;
    }
}

module.exports = {
    runMediaCleanup,
    startMediaCleanupWorker,
    stopMediaCleanupWorker
};
