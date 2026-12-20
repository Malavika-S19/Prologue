const sharp = require("sharp");

const allowedFormats = new Set([
    "jpeg",
    "png",
    "webp"
]);

function invalidImage() {
    const error = new Error(
        "Invalid or unsupported image"
    );

    error.code = "INVALID_IMAGE";

    return error;
}

async function processProfilePicture(buffer) {

    if (
        !Buffer.isBuffer(buffer) ||
        buffer.length === 0 ||
        buffer.length > 5 * 1024 * 1024
    ) {
        throw invalidImage();
    }

    try {
        const image = sharp(buffer, {
            limitInputPixels: 25000000,
            failOn: "warning"
        });

        const metadata = await image.metadata();

        if (
            !allowedFormats.has(metadata.format) ||
            !metadata.width ||
            !metadata.height ||
            (metadata.pages || 1) > 1
        ) {
            throw invalidImage();
        }

        return await image
            .rotate()
            .resize(400, 400, {
                fit: "cover",
                position: "centre"
            })
            .webp({
                quality: 85
            })
            .toBuffer();

    } catch (error) {
        throw invalidImage();
    }
}

module.exports = {
    processProfilePicture
};
