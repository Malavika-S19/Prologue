"use strict";

const crypto = require("node:crypto");

const {
    getCloudinary
} = require("../config/cloudinary");

const {
    validateKind
} = require("../validators/newspaperMediaValidator");

function fail(code) {
    throw Object.assign(new Error(code), { code });
}

function resourceType(kind) {
    validateKind(kind);

    return kind === "cover" ? "image" : "raw";
}

function validateReference(kind, publicId) {
    validateKind(kind);

    const pattern = kind === "cover"
        ? /^prologue\/newspaper\/covers\/[a-f0-9-]{36}$/
        : /^prologue\/newspaper\/pdfs\/[a-f0-9-]{36}\.pdf$/;

    if (
        typeof publicId !== "string" ||
        !pattern.test(publicId)
    ) {
        fail("INVALID_NEWSPAPER_MEDIA");
    }

    return publicId;
}

async function uploadMedia(kind, buffer) {
    validateKind(kind);

    const cloudinary = getCloudinary();

    const publicId = kind === "cover"
        ? "prologue/newspaper/covers/" + crypto.randomUUID()
        : "prologue/newspaper/pdfs/" + crypto.randomUUID() + ".pdf";

    const options = {
        public_id: publicId,
        resource_type: resourceType(kind),
        type: "authenticated",
        overwrite: false,
        timeout: 30000
    };

    if (kind === "cover") {
        options.format = "webp";
    }

    return new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
            options,
            (error, result) => {
                if (
                    error ||
                    !result ||
                    result.public_id !== publicId ||
                    result.type !== "authenticated"
                ) {
                    return reject(Object.assign(
                        new Error("Newspaper upload failed"),
                        { code: "STORAGE_UPLOAD_FAILED" }
                    ));
                }

                resolve(publicId);
            }
        );

        stream.on("error", () => {
            reject(Object.assign(
                new Error("Newspaper upload failed"),
                { code: "STORAGE_UPLOAD_FAILED" }
            ));
        });

        stream.end(buffer);
    });
}

async function deleteMedia(kind, publicId) {
    validateReference(kind, publicId);

    const cloudinary = getCloudinary();

    const result = await cloudinary.uploader.destroy(
        publicId,
        {
            resource_type: resourceType(kind),
            type: "authenticated",
            invalidate: true,
            timeout: 30000
        }
    );

    if (!["ok", "not found"].includes(result.result)) {
        fail("STORAGE_DELETE_FAILED");
    }

    return true;
}

function createAccessUrl(kind, publicId) {
    validateReference(kind, publicId);

    const cloudinary = getCloudinary();

    return cloudinary.utils.private_download_url(
        publicId,
        kind === "cover" ? "webp" : "",
        {
            resource_type: resourceType(kind),
            type: "authenticated",
            expires_at: Math.floor(Date.now() / 1000) + 300,
            attachment: false
        }
    );
}

module.exports = {
    resourceType,
    validateReference,
    uploadMedia,
    deleteMedia,
    createAccessUrl
};
