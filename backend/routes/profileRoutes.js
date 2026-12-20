const express = require("express");

const profileController = require("../controllers/profileController");

const { authenticate } = require("../middleware/authMiddleware");

const {
    validateProfileUpdate,
    validatePrivacyUpdate,
    validateUsername
} = require("../validators/profileValidator");

const router = express.Router();

router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
});

router.get(
    "/me",
    authenticate,
    profileController.getOwnProfile
);

router.patch(
    "/me",
    authenticate,
    validateProfileUpdate,
    profileController.updateProfile
);

router.patch(
    "/me/privacy",
    authenticate,
    validatePrivacyUpdate,
    profileController.updatePrivacy
);

router.get(
    "/:username",
    validateUsername,
    profileController.getPublicProfile
);

module.exports = router;
