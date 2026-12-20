const express = require("express");
const { rateLimit } = require("express-rate-limit");

const { authenticate } = require(
    "../middleware/authMiddleware"
);

const { uploadProfilePicture } = require(
    "../middleware/uploadMiddleware"
);

const controller = require(
    "../controllers/profilePictureController"
);

const router = express.Router();

const pictureLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: {
        message: "Too many picture requests. Try again later."
    }
});

router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
});

router.get(
    "/",
    authenticate,
    controller.getPicture
);

router.post(
    "/",
    authenticate,
    pictureLimiter,
    uploadProfilePicture,
    controller.uploadPicture
);

router.delete(
    "/",
    authenticate,
    pictureLimiter,
    controller.removePicture
);

module.exports = router;
