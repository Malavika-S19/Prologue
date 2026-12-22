
const express = require("express");
const router = express.Router();

const readingGoalsController = require("../controllers/readingGoalsController");
const { authenticate } = require("../middleware/authMiddleware");

// All reading goal routes require authentication
router.use(authenticate);

// Get all goals
router.get("/", readingGoalsController.getAllGoals);

// Get one goal
router.get("/:id", readingGoalsController.getGoalById);

// Create a goal
router.post("/", readingGoalsController.createGoal);

// Update a goal
router.put("/:id", readingGoalsController.updateGoal);

// Delete a goal
router.delete("/:id", readingGoalsController.deleteGoal);

module.exports = router;
