
const pool = require("../config/db");

// Get all categories
const getAllCategories = async () => {
    const [rows] = await pool.query(
        "SELECT * FROM categories ORDER BY name ASC"
    );

    return rows;
};

// Get category by ID
const getCategoryById = async (id) => {
    const [rows] = await pool.query(
        "SELECT * FROM categories WHERE id = ?",
        [id]
    );

    return rows[0] || null;
};

// Create category
const createCategory = async (name, description) => {
    const [result] = await pool.query(
        "INSERT INTO categories (name, description) VALUES (?, ?)",
        [name, description]
    );

    return result.insertId;
};

// Update category
const updateCategory = async (id, name, description) => {
    // Check whether the category exists first
    const [existingCategory] = await pool.query(
        "SELECT id FROM categories WHERE id = ?",
        [id]
    );

    if (existingCategory.length === 0) {
        return null;
    }

    // Update category details
    await pool.query(
        "UPDATE categories SET name = ?, description = ? WHERE id = ?",
        [name, description, id]
    );

    return true;
};

// Delete category only if no books use it
const deleteCategory = async (id) => {
    const [books] = await pool.query(
        "SELECT COUNT(*) AS total FROM books WHERE category_id = ?",
        [id]
    );

    if (books[0].total > 0) {
        return false;
    }

    const [result] = await pool.query(
        "DELETE FROM categories WHERE id = ?",
        [id]
    );

    return result.affectedRows;
};

module.exports = {
    getAllCategories,
    getCategoryById,
    createCategory,
    updateCategory,
    deleteCategory
};
