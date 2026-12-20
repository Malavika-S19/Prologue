const pictureModel = require("../models/profilePictureModel");
const imageService = require("./imageService");
const storageService = require("./storageService");

async function cleanupImage(publicId) {

    if (!publicId) return true;

    try {
        await storageService.deleteImage(publicId);
        return true;

    } catch (error) {
        console.error(
            "Image cleanup failed:",
            publicId,
            error.code || error.name
        );

        return false;
    }
}

async function getPicture(userId) {

    const picture = await pictureModel.getProfilePicture(userId);

    if (!picture) return null;

    return {
        profile_picture_url: picture.profile_picture_url
    };
}

async function uploadPicture(userId, buffer) {

    const existing = await pictureModel.getProfilePicture(userId);

    if (!existing) return null;

    const processed = await imageService.processProfilePicture(
        buffer
    );

    const uploaded = await storageService.uploadImage(
        processed,
        "profile-pictures"
    );

    let updated;

    try {
        updated = await pictureModel.replaceProfilePicture(
            userId,
            uploaded.url,
            uploaded.public_id
        );

    } catch (error) {
        // Preserve the new image if the database outcome
        // is uncertain. Reconcile it before deletion.
        console.error(
            "Image database update failed:",
            uploaded.public_id,
            error.code || error.name
        );

        throw error;
    }

    if (!updated) {
        await cleanupImage(uploaded.public_id);
        return null;
    }

    const cleaned = await cleanupImage(
        updated.previous_picture.profile_picture_public_id
    );

    return {
        profile_picture_url: updated.profile_picture_url,
        cleanup_pending: !cleaned
    };
}

async function removePicture(userId) {

    const updated = await pictureModel.removeProfilePicture(
        userId
    );

    if (!updated) return null;

    const cleaned = await cleanupImage(
        updated.previous_picture.profile_picture_public_id
    );

    return {
        profile_picture_url: null,
        cleanup_pending: !cleaned
    };
}

module.exports = {
    getPicture,
    uploadPicture,
    removePicture
};
