
const express = require("express");
const router = express.Router();

const competitionsController =
    require("../controllers/competitionsController");

const { authenticate } = require("../middleware/authMiddleware");
const { allowRoles } = require("../middleware/roleMiddleware");

// Public routes
router.get("/", competitionsController.getAllCompetitions);

router.get(
    "/:competitionId/results",
    competitionsController.getCompetitionResults
);

router.get("/:id", competitionsController.getCompetitionById);

// Admin routes
router.post(
    "/",
    authenticate,
    allowRoles("admin"),
    competitionsController.createCompetition
);

router.put(
    "/:id",
    authenticate,
    allowRoles("admin"),
    competitionsController.updateCompetition
);

router.delete(
    "/:id",
    authenticate,
    allowRoles("admin"),
    competitionsController.deleteCompetition
);

router.get(
    "/:competitionId/entries",
    authenticate,
    allowRoles("admin"),
    competitionsController.getCompetitionEntries
);

router.post(
    "/:competitionId/results",
    authenticate,
    allowRoles("admin"),
    competitionsController.publishResult
);

// Authenticated user routes
router.post(
    "/:competitionId/entries",
    authenticate,
    competitionsController.submitEntry
);

router.patch(
    "/:competitionId/withdraw",
    authenticate,
    competitionsController.withdrawEntry
);

module.exports = router;
