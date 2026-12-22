
const categoriesModel = require("../models/categoriesModel");

// Validate category ID
const isValidId = (id) => {
    return Number.isSafeInteger(Number(id)) && Number(id) > 0;
};

// Validate category description
const isValidDescription = (description) => {
    return (
        description === undefined ||
        description === null ||
        typeof description === "string"
    );
};

// Get all categories
const getAllCategories = async (req, res, next) => {
    try {
        const categories = await categoriesModel.getAllCategories();

        res.status(200).json({
            success: true,
            count: categories.length,
            data: categories
        });
    } catch (error) {
        next(error);
    }
};

// Get category by ID
const getCategoryById = async (req, res, next) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid category ID."
            });
        }

        const category = await categoriesModel.getCategoryById(Number(id));

        if (!category) {
            return res.status(404).json({
                success: false,
                message: "Category not found."
            });
        }

        res.status(200).json({
            success: true,
            data: category
        });
    } catch (error) {
        next(error);
    }
};

// Create category
const createCategory = async (req, res, next) => {
    try {
        const { name, description } = req.body;

        if (typeof name !== "string" || !name.trim()) {
            return res.status(400).json({
                success: false,
                message: "Category name is required."
            });
        }

        if (!isValidDescription(description)) {
            return res.status(400).json({
                success: false,
                message: "Description must be text."
            });
        }

        const categoryId = await categoriesModel.createCategory(
            name.trim(),
            description?.trim() || null
        );

        res.status(201).json({
            success: true,
            message: "Category created successfully.",
            data: {
                id: categoryId,
                name: name.trim()
            }
        });
    } catch (error) {
        next(error);
    }
};

// Update category
const updateCategory = async (req, res, next) => {
    try {
        const { id } = req.params;
        const { name, description } = req.body;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid category ID."
            });
        }

        if (typeof name !== "string" || !name.trim()) {
            return res.status(400).json({
                success: false,
                message: "Category name is required."
            });
        }

        if (!isValidDescription(description)) {
            return res.status(400).json({
                success: false,
                message: "Description must be text."
            });
        }

        const result = await categoriesModel.updateCategory(
            Number(id),
            name.trim(),
            description?.trim() || null
        );

        if (result === null) {
            return res.status(404).json({
                success: false,
                message: "Category not found."
            });
        }

        res.status(200).json({
            success: true,
            message: "Category updated successfully."
        });
    } catch (error) {
        next(error);
    }
};

// Delete category
const deleteCategory = async (req, res, next) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid category ID."
            });
        }

        const result = await categoriesModel.deleteCategory(Number(id));

        if (result === false) {
            return res.status(409).json({
                success: false,
                message: "Cannot delete a category that has books assigned to it."
            });
        }

        if (!result) {
            return res.status(404).json({
                success: false,
                message: "Category not found."
            });
        }

        res.status(200).json({
            success: true,
            message: "Category deleted successfully."
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    getAllCategories,
    getCategoryById,
    createCategory,
    updateCategory,
    deleteCategory
};
