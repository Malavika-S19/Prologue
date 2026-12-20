const preferenceModel = require("../models/preferenceModel");
const { INTERESTS } = require("../validators/preferenceValidator");

function getOptions() {
    return INTERESTS.map(interest => ({
        value: interest,
        label: interest
            .split("_")
            .map(word =>
                word.charAt(0).toUpperCase() + word.slice(1)
            )
            .join(" ")
    }));
}

async function getPreferences(userId) {
    const status = await preferenceModel.getOnboardingStatus(userId);

    if (status === null) {
        return null;
    }

    const interests = await preferenceModel.getPreferences(userId);

    return {
        interests,
        onboarding_completed: status
    };
}

async function updatePreferences(userId, interests) {
    return preferenceModel.savePreferences(
        userId,
        interests,
        false
    );
}

async function getOnboardingStatus(userId) {
    const status = await preferenceModel.getOnboardingStatus(userId);

    if (status === null) {
        return null;
    }

    return {
        onboarding_completed: status
    };
}

async function completeOnboarding(userId, interests) {
    return preferenceModel.savePreferences(
        userId,
        interests,
        true
    );
}

async function skipOnboarding(userId) {
    return preferenceModel.savePreferences(
        userId,
        undefined,
        true
    );
}

module.exports = {
    getOptions,
    getPreferences,
    updatePreferences,
    getOnboardingStatus,
    completeOnboarding,
    skipOnboarding
};
