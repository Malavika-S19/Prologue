
const express = require("express");
const router = express.Router();

const categoriesController = require("../controllers/categoriesController");
const { authenticate } = require("../middleware/authMiddleware");
const { allowRoles } = require("../middleware/roleMiddleware");

// PUBLIC ROUTES
router.get("/", categoriesController.getAllCategories);
router.get("/:id", categoriesController.getCategoryById);

// ADMIN ROUTES
router.post(
    "/",
    authenticate,
    allowRoles("admin"),
    categoriesController.createCategory
);

router.put(
    "/:id",
    authenticate,
    allowRoles("admin"),
    categoriesController.updateCategory
);

router.delete(
    "/:id",
    authenticate,
    allowRoles("admin"),
    categoriesController.deleteCategory
);

module.exports = router;
