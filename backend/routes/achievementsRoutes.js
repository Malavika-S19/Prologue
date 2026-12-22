
const express = require("express");
const router = express.Router();

const achievementsController = require("../controllers/achievementsController");
const { authenticate } = require("../middleware/authMiddleware");

// Public: view available achievements
router.get("/", achievementsController.getAllAchievements);

// Protected: view earned achievements
router.get(
    "/user/me",
    authenticate,
    achievementsController.getUserAchievements
);

// Public: view one achievement
router.get("/:id", achievementsController.getAchievementById);

module.exports = router;
