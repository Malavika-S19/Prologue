const express = require("express");

const preferenceController = require(
    "../controllers/preferenceController"
);

const { authenticate } = require(
    "../middleware/authMiddleware"
);

const { validateInterests } = require(
    "../validators/preferenceValidator"
);

const router = express.Router();

router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
});

router.get(
    "/options",
    preferenceController.getOptions
);

router.get(
    "/me",
    authenticate,
    preferenceController.getPreferences
);

router.put(
    "/me",
    authenticate,
    validateInterests,
    preferenceController.updatePreferences
);

router.get(
    "/onboarding",
    authenticate,
    preferenceController.getOnboardingStatus
);

router.post(
    "/onboarding/complete",
    authenticate,
    validateInterests,
    preferenceController.completeOnboarding
);

router.post(
    "/onboarding/skip",
    authenticate,
    preferenceController.skipOnboarding
);

module.exports = router;
