const multer = require("multer");

const allowedTypes = new Set([
    "image/jpeg",
    "image/png",
    "image/webp"
]);

const upload = multer({
    storage: multer.memoryStorage(),

    limits: {
        fileSize: 5 * 1024 * 1024,
        files: 1,
        fields: 0,
        parts: 2
    },

    fileFilter(req, file, callback) {
        if (!allowedTypes.has(file.mimetype)) {
            const error = new Error(
                "Only JPEG, PNG and WebP images are allowed"
            );

            error.code = "INVALID_IMAGE_TYPE";

            return callback(error);
        }

        callback(null, true);
    }
});

function uploadProfilePicture(req, res, next) {
    upload.single("profile_picture")(req, res, error => {

        if (error) {
            if (error.code === "LIMIT_FILE_SIZE") {
                return res.status(413).json({
                    message: "Image must not exceed 5 MB"
                });
            }

            if (error.code === "INVALID_IMAGE_TYPE") {
                return res.status(400).json({
                    message: error.message
                });
            }

            if (error instanceof multer.MulterError) {
                return res.status(400).json({
                    message: "Invalid image upload request"
                });
            }

            return next(error);
        }

        if (!req.file) {
            return res.status(400).json({
                message: "Profile picture is required"
            });
        }

        next();
    });
}

module.exports = {
    uploadProfilePicture
};
