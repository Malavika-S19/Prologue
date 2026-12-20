const crypto = require("node:crypto");

const {
    getCloudinary
} = require("../config/cloudinary");

const allowedFolders = new Set([
    "profile-pictures",
    "gallery",
    "community",
    "story-covers",
    "newspaper"
]);

async function uploadImage(buffer, folder) {

    if (!Buffer.isBuffer(buffer) || !buffer.length) {
        throw new Error("Valid image buffer is required");
    }

    if (!allowedFolders.has(folder)) {
        throw new Error("Invalid image storage folder");
    }

    const cloudinary = getCloudinary();

    const publicId =
        "prologue/" +
        folder +
        "/" +
        crypto.randomUUID();

    return new Promise((resolve, reject) => {

        const stream = cloudinary.uploader.upload_stream(
            {
                resource_type: "image",
                public_id: publicId,
                overwrite: false,
                format: "webp",
                timeout: 30000
            },

            (error, result) => {

                if (error || !result) {
                    const uploadError = new Error(
                        "Cloud image upload failed"
                    );

                    uploadError.code = "STORAGE_UPLOAD_FAILED";

                    return reject(uploadError);
                }

                resolve({
                    url: result.secure_url,
                    public_id: result.public_id,
                    width: result.width,
                    height: result.height,
                    format: result.format,
                    bytes: result.bytes
                });
            }
        );

        stream.on("error", () => {
            const error = new Error(
                "Cloud image upload stream failed"
            );

            error.code = "STORAGE_UPLOAD_FAILED";

            reject(error);
        });

        stream.end(buffer);
    });
}

async function deleteImage(publicId) {

    if (
        typeof publicId !== "string" ||
        !/^prologue\/(profile-pictures|gallery|community|story-covers|newspaper)\/[a-f0-9-]{36}$/.test(publicId)
    ) {
        throw new Error("Invalid cloud image identifier");
    }

    const cloudinary = getCloudinary();

    let result;

    try {
        result = await cloudinary.uploader.destroy(
            publicId,
            {
                resource_type: "image",
                invalidate: true,
                timeout: 30000
            }
        );

    } catch (error) {
        const storageError = new Error(
            "Cloud image deletion failed"
        );

        storageError.code = "STORAGE_DELETE_FAILED";

        throw storageError;
    }

    if (
        result.result !== "ok" &&
        result.result !== "not found"
    ) {
        const error = new Error(
            "Cloud image deletion failed"
        );

        error.code = "STORAGE_DELETE_FAILED";

        throw error;
    }

    return true;
}

module.exports = {
    uploadImage,
    deleteImage
};
