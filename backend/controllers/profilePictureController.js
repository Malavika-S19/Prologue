const pictureService = require(
    "../services/profilePictureService"
);

function handleError(error, res, next) {

    if (error.code === "INVALID_IMAGE") {
        return res.status(400).json({
            message: "Invalid or unsupported image"
        });
    }

    if (error.code === "STORAGE_NOT_CONFIGURED") {
        return res.status(503).json({
            message: "Image storage is temporarily unavailable"
        });
    }

    if (error.code === "STORAGE_UPLOAD_FAILED") {
        return res.status(502).json({
            message: "Image upload failed. Please try again."
        });
    }

    return next(error);
}

async function getPicture(req, res, next) {

    try {
        const result = await pictureService.getPicture(
            req.user.id
        );

        if (!result) {
            return res.status(404).json({
                message: "Profile not found"
            });
        }

        return res.status(200).json(result);

    } catch (error) {
        return handleError(error, res, next);
    }
}

async function uploadPicture(req, res, next) {

    try {
        const result = await pictureService.uploadPicture(
            req.user.id,
            req.file.buffer
        );

        if (!result) {
            return res.status(404).json({
                message: "Profile not found"
            });
        }

        return res.status(200).json({
            message: "Profile picture updated successfully",
            ...result
        });

    } catch (error) {
        return handleError(error, res, next);
    }
}

async function removePicture(req, res, next) {

    try {
        const result = await pictureService.removePicture(
            req.user.id
        );

        if (!result) {
            return res.status(404).json({
                message: "Profile not found"
            });
        }

        return res.status(200).json({
            message: "Profile picture removed successfully",
            ...result
        });

    } catch (error) {
        return handleError(error, res, next);
    }
}

module.exports = {
    getPicture,
    uploadPicture,
    removePicture
};
