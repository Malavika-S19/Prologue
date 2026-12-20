const profileModel = require("../models/profileModel");

function formatProfile(profile) {
    if (!profile) {
        return null;
    }

    return {
        ...profile,
        is_public: Boolean(profile.is_public),
        show_reading_activity: Boolean(profile.show_reading_activity),
        show_writing_activity: Boolean(profile.show_writing_activity),
        show_interests: Boolean(profile.show_interests)
    };
}

async function getOwnProfile(userId) {
    const profile = await profileModel.findOwnProfile(userId);

    if (!profile) {
        return null;
    }

    return {
        ...formatProfile(profile),
        onboarding_completed: Boolean(profile.onboarding_completed)
    };
}

async function getPublicProfile(username) {
    const profile = await profileModel.findPublicProfile(username);

    return formatProfile(profile);
}

async function updateProfile(userId, data) {
    const profile = await profileModel.updateProfile(userId, data);

    if (!profile) {
        return null;
    }

    return {
        ...formatProfile(profile),
        onboarding_completed: Boolean(profile.onboarding_completed)
    };
}

async function updatePrivacy(userId, data) {
    const profile = await profileModel.updatePrivacy(userId, data);

    if (!profile) {
        return null;
    }

    return {
        ...formatProfile(profile),
        onboarding_completed: Boolean(profile.onboarding_completed)
    };
}

module.exports = {
    getOwnProfile,
    getPublicProfile,
    updateProfile,
    updatePrivacy
};
