
const express = require("express");
const router = express.Router();

const eventsController = require("../controllers/eventsController");

const { authenticate } = require("../middleware/authMiddleware");
const { allowRoles } = require("../middleware/roleMiddleware");

// Public routes
router.get("/", eventsController.getAllEvents);
router.get("/:id", eventsController.getEventById);

// Admin routes
router.post(
    "/",
    authenticate,
    allowRoles("admin"),
    eventsController.createEvent
);

router.put(
    "/:id",
    authenticate,
    allowRoles("admin"),
    eventsController.updateEvent
);

router.delete(
    "/:id",
    authenticate,
    allowRoles("admin"),
    eventsController.deleteEvent
);

router.get(
    "/:eventId/registrations",
    authenticate,
    allowRoles("admin"),
    eventsController.getEventRegistrations
);

// Authenticated user routes
router.post(
    "/:eventId/register",
    authenticate,
    eventsController.registerForEvent
);

router.patch(
    "/:eventId/cancel-registration",
    authenticate,
    eventsController.cancelEventRegistration
);

module.exports = router;
