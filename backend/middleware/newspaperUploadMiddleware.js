"use strict";

const multer = require("multer");

const {
    COVER_LIMIT,
    PDF_LIMIT
} = require("../validators/newspaperMediaValidator");

function createUpload(types, limit) {
    const upload = multer({
        storage: multer.memoryStorage(),
        limits: {
            fileSize: limit,
            files: 1,
            fields: 0,
            parts: 2
        },
        fileFilter(req, file, callback) {
            if (!types.includes(file.mimetype)) {
                return callback(Object.assign(
                    new Error("Unsupported file type"),
                    { code: "INVALID_NEWSPAPER_MEDIA" }
                ));
            }

            callback(null, true);
        }
    });

    return (req, res, next) => {
        upload.single("file")(req, res, error => {
            if (error?.code === "LIMIT_FILE_SIZE") {
                return res.status(413).json({
                    code: "NEWSPAPER_FILE_TOO_LARGE"
                });
            }

            if (
                error instanceof multer.MulterError ||
                error?.code === "INVALID_NEWSPAPER_MEDIA" ||
                (!error && !req.file)
            ) {
                return res.status(400).json({
                    code: "INVALID_NEWSPAPER_MEDIA"
                });
            }

            if (error) {
                return next(error);
            }

            next();
        });
    };
}

const uploadCover = createUpload([
    "image/jpeg",
    "image/png",
    "image/webp"
], COVER_LIMIT);

const uploadPdf = createUpload([
    "application/pdf"
], PDF_LIMIT);

module.exports = {
    uploadCover,
    uploadPdf
};
