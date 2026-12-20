const eligibility = require("../models/permanentDeletionModel");
const transaction = require("../models/permanentDeletionTransactionModel");

const INTERVAL_MS = 60 * 60 * 1000;
const BATCH_SIZE = 25;

let timer = null;
let running = false;

async function runPermanentDeletion() {
    if (process.env.ENABLE_PERMANENT_DELETION !== "true") {
        return { status: "disabled" };
    }

    if (running) {
        return { status: "already_running" };
    }

    running = true;

    const summary = {
        status: "completed",
        checked: 0,
        deleted: 0,
        skipped: 0,
        failed: 0
    };

    try {
        const accounts =
            await eligibility.getEligibleAccounts(BATCH_SIZE);

        for (const account of accounts) {
            if (
                process.env.ENABLE_PERMANENT_DELETION !== "true"
            ) {
                summary.status = "stopped";
                break;
            }

            summary.checked++;

            try {
                const result =
                    await transaction.permanentlyDeleteAccount(
                        account.user_id,
                        account.deletion_request_id
                    );

                if (result.status === "deleted") {
                    summary.deleted++;
                } else {
                    summary.skipped++;
                }

                if (
                    result.status === "schema_review_required"
                ) {
                    summary.status = "schema_review_required";
                    break;
                }

            } catch (error) {
                summary.failed++;

                console.error(
                    "Permanent deletion operation failed:",
                    error.code || error.name
                );
            }
        }

        return summary;

    } finally {
        running = false;
    }
}

function startPermanentDeletionWorker() {
    if (
        timer ||
        process.env.ENABLE_PERMANENT_DELETION !== "true"
    ) {
        return false;
    }

    timer = setInterval(async () => {
        try {
            const result = await runPermanentDeletion();

            console.log(
                "Permanent deletion worker:",
                result
            );
        } catch (error) {
            console.error(
                "Permanent deletion worker failed:",
                error.code || error.name
            );
        }
    }, INTERVAL_MS);

    timer.unref();

    return true;
}

function stopPermanentDeletionWorker() {
    if (timer) {
        clearInterval(timer);
        timer = null;
    }
}

module.exports = {
    runPermanentDeletion,
    startPermanentDeletionWorker,
    stopPermanentDeletionWorker
};
