"use strict";

const sharp = require("sharp");

const COVER_LIMIT = 5 * 1024 * 1024;
const PDF_LIMIT = 10 * 1024 * 1024;

function invalid() {
    throw Object.assign(
        new Error("Invalid newspaper media"),
        { code: "INVALID_NEWSPAPER_MEDIA" }
    );
}

function validateKind(kind) {
    if (!["cover", "pdf"].includes(kind)) {
        invalid();
    }

    return kind;
}

async function processCover(buffer) {
    if (
        !Buffer.isBuffer(buffer) ||
        !buffer.length ||
        buffer.length > COVER_LIMIT
    ) {
        invalid();
    }

    try {
        const image = sharp(buffer, {
            limitInputPixels: 25000000,
            failOn: "warning"
        });

        const metadata = await image.metadata();

        if (
            !["jpeg", "png", "webp"].includes(metadata.format) ||
            !metadata.width ||
            !metadata.height ||
            (metadata.pages || 1) !== 1
        ) {
            invalid();
        }

        return await image
            .rotate()
            .resize({
                width: 1600,
                height: 2000,
                fit: "inside",
                withoutEnlargement: true
            })
            .webp({ quality: 85 })
            .toBuffer();

    } catch {
        invalid();
    }
}

function validatePdf(buffer) {
    if (
        !Buffer.isBuffer(buffer) ||
        buffer.length < 20 ||
        buffer.length > PDF_LIMIT
    ) {
        invalid();
    }

    const header = buffer.subarray(0, 16).toString("ascii");

    const tail = buffer
        .subarray(Math.max(0, buffer.length - 1024))
        .toString("latin1");

    if (
        !/^%PDF-(1\.[0-7]|2\.0)(\r|\n)/.test(header) ||
        !/%%EOF\s*$/.test(tail)
    ) {
        invalid();
    }

    return buffer;
}

module.exports = {
    COVER_LIMIT,
    PDF_LIMIT,
    validateKind,
    processCover,
    validatePdf
};
