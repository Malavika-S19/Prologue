const {
    runMembershipReminders
} = require("./membershipReminderService");

const INTERVAL_MS = 60 * 60 * 1000;

let timer = null;
let running = null;

function runOnce() {
    if (running) return running;

    running = Promise.resolve()
        .then(() => runMembershipReminders())
        .catch(error => {
            console.error(
                "Membership reminder job failed:",
                error.code || error.name
            );
        })
        .finally(() => {
            running = null;
        });

    return running;
}

function startMembershipReminderScheduler() {
    if (
        process.env.ENABLE_MEMBERSHIP_REMINDERS !== "true" ||
        process.env.NODE_ENV === "test" ||
        timer
    ) {
        return false;
    }

    timer = setInterval(runOnce, INTERVAL_MS);

    timer.unref();

    runOnce();

    console.log("Membership reminder scheduler started.");

    return true;
}

async function stopMembershipReminderScheduler() {
    if (timer) {
        clearInterval(timer);
        timer = null;
    }

    if (running) {
        await running;
    }
}

module.exports = {
    startMembershipReminderScheduler,
    stopMembershipReminderScheduler
};
