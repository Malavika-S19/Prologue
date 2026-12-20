const preferenceService = require("../services/preferenceService");

function notFound(res) {
    return res.status(404).json({
        message: "Account not found or unavailable"
    });
}

function getOptions(req, res) {
    return res.status(200).json({
        interests: preferenceService.getOptions()
    });
}

async function getPreferences(req, res) {
    const result = await preferenceService.getPreferences(
        req.user.id
    );

    if (!result) return notFound(res);

    return res.status(200).json(result);
}

async function updatePreferences(req, res) {
    const result = await preferenceService.updatePreferences(
        req.user.id,
        req.body.interests
    );

    if (!result) return notFound(res);

    return res.status(200).json({
        message: "Preferences updated successfully",
        ...result
    });
}

async function getOnboardingStatus(req, res) {
    const result = await preferenceService.getOnboardingStatus(
        req.user.id
    );

    if (!result) return notFound(res);

    return res.status(200).json(result);
}

async function completeOnboarding(req, res) {
    const result = await preferenceService.completeOnboarding(
        req.user.id,
        req.body.interests
    );

    if (!result) return notFound(res);

    return res.status(200).json({
        message: "Onboarding completed successfully",
        ...result
    });
}

async function skipOnboarding(req, res) {
    const result = await preferenceService.skipOnboarding(
        req.user.id
    );

    if (!result) return notFound(res);

    return res.status(200).json({
        message: "Onboarding skipped successfully",
        ...result
    });
}

module.exports = {
    getOptions,
    getPreferences,
    updatePreferences,
    getOnboardingStatus,
    completeOnboarding,
    skipOnboarding
};
