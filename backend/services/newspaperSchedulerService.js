"use strict";

const {
    publishDueIssues
} = require("../models/newspaperPublicationModel");

let timer = null;
let running = null;

async function tick() {
    if (running) {
        return running;
    }

    running = (async () => {
        try {
            await publishDueIssues();
        } catch (error) {
            console.error(
                "Newspaper scheduler failed:",
                error.code || error.name
            );
        }
    })();

    try {
        await running;
    } finally {
        running = null;
    }
}

function startNewspaperScheduler() {
    if (
        timer ||
        process.env.NODE_ENV === "test" ||
        process.env.ENABLE_NEWSPAPER_SCHEDULER !== "true"
    ) {
        return;
    }

    timer = setInterval(() => {
        void tick();
    }, 60000);

    timer.unref();

    void tick();
}

async function stopNewspaperScheduler() {
    if (timer) {
        clearInterval(timer);
        timer = null;
    }

    if (running) {
        await running;
    }
}

module.exports = {
    startNewspaperScheduler,
    stopNewspaperScheduler
};
