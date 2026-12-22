
const express = require("express");
const router = express.Router();

const dailyThoughtsController = require("../controllers/dailyThoughtsController");
const favouritesController = require("../controllers/favouritesController");
const literaryCalendarController = require("../controllers/literaryCalendarController");
const contactMessagesController = require("../controllers/contactMessagesController");

const { authenticate } = require("../middleware/authMiddleware");
const { allowRoles } = require("../middleware/roleMiddleware");

// ==========================================
// DAILY THOUGHTS
// ==========================================

// Public
router.get("/thoughts", dailyThoughtsController.getAllDailyThoughts);
router.get("/thoughts/:id", dailyThoughtsController.getDailyThoughtById);

// Admin
router.post(
    "/thoughts",
    authenticate,
    allowRoles("admin"),
    dailyThoughtsController.createDailyThought
);

router.put(
    "/thoughts/:id",
    authenticate,
    allowRoles("admin"),
    dailyThoughtsController.updateDailyThought
);

router.delete(
    "/thoughts/:id",
    authenticate,
    allowRoles("admin"),
    dailyThoughtsController.deactivateDailyThought
);


// ==========================================
// USER FAVOURITES
// ==========================================

// Authenticated users
router.get("/favourites", authenticate, favouritesController.getUserFavourites);
router.post("/favourites", authenticate, favouritesController.addFavourite);
router.delete("/favourites", authenticate, favouritesController.removeFavourite);


// ==========================================
// LITERARY CALENDAR
// ==========================================

// Public
router.get("/calendar", literaryCalendarController.getAllCalendarEvents);
router.get("/calendar/:id", literaryCalendarController.getCalendarEventById);

// Admin
router.post(
    "/calendar",
    authenticate,
    allowRoles("admin"),
    literaryCalendarController.createCalendarEvent
);

router.put(
    "/calendar/:id",
    authenticate,
    allowRoles("admin"),
    literaryCalendarController.updateCalendarEvent
);

router.delete(
    "/calendar/:id",
    authenticate,
    allowRoles("admin"),
    literaryCalendarController.deleteCalendarEvent
);


// ==========================================
// CONTACT MESSAGES
// ==========================================

// Public or logged-in users
router.post("/contact", contactMessagesController.createContactMessage);

// Admin
router.get(
    "/contact",
    authenticate,
    allowRoles("admin"),
    contactMessagesController.getAllContactMessages
);

router.patch(
    "/contact/:id/status",
    authenticate,
    allowRoles("admin"),
    contactMessagesController.updateContactMessageStatus
);

module.exports = router;
