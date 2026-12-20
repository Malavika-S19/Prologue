const profileService = require("../services/profileService");

async function getOwnProfile(req, res) {
    const profile = await profileService.getOwnProfile(req.user.id);

    if (!profile) {
        return res.status(404).json({
            message: "Profile not found"
        });
    }

    return res.status(200).json({ profile });
}

async function getPublicProfile(req, res) {
    const profile = await profileService.getPublicProfile(
        req.params.username
    );

    if (!profile) {
        return res.status(404).json({
            message: "Profile not found or unavailable"
        });
    }

    return res.status(200).json({ profile });
}

async function updateProfile(req, res) {
    const profile = await profileService.updateProfile(
        req.user.id,
        req.body
    );

    if (!profile) {
        return res.status(404).json({
            message: "Profile not found"
        });
    }

    return res.status(200).json({
        message: "Profile updated successfully",
        profile
    });
}

async function updatePrivacy(req, res) {
    const profile = await profileService.updatePrivacy(
        req.user.id,
        req.body
    );

    if (!profile) {
        return res.status(404).json({
            message: "Profile not found"
        });
    }

    return res.status(200).json({
        message: "Privacy settings updated successfully",
        profile
    });
}

module.exports = {
    getOwnProfile,
    getPublicProfile,
    updateProfile,
    updatePrivacy
};
