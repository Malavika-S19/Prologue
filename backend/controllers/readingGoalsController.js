
const readingGoalsModel = require("../models/readingGoalsModel");

const isValidId = (id) => {
    const value = Number(id);
    return Number.isSafeInteger(value) && value > 0;
};

const isValidDate = (date) => {
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return false;
    }

    const parsed = new Date(`${date}T00:00:00Z`);

    return !Number.isNaN(parsed.getTime()) &&
        parsed.toISOString().slice(0, 10) === date;
};

const validGoalTypes = ["books", "pages"];
const validStatuses = ["active", "completed", "cancelled"];

// Get all goals
const getAllGoals = async (req, res, next) => {
    try {
        const goals = await readingGoalsModel.getAllGoals(req.user.id);

        res.status(200).json({
            success: true,
            count: goals.length,
            data: goals
        });
    } catch (error) {
        next(error);
    }
};

// Get one goal
const getGoalById = async (req, res, next) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid goal ID."
            });
        }

        const goal = await readingGoalsModel.getGoalById(
            Number(id),
            req.user.id
        );

        if (!goal) {
            return res.status(404).json({
                success: false,
                message: "Reading goal not found."
            });
        }

        res.status(200).json({
            success: true,
            data: goal
        });
    } catch (error) {
        next(error);
    }
};

// Create a goal
const createGoal = async (req, res, next) => {
    try {
        const { goal_type, target_value, start_date, end_date } = req.body;

        if (!validGoalTypes.includes(goal_type)) {
            return res.status(400).json({
                success: false,
                message: "goal_type must be books or pages."
            });
        }

        if (
            !Number.isSafeInteger(target_value) ||
            target_value <= 0 ||
            target_value > 4294967295
        ) {
            return res.status(400).json({
                success: false,
                message: "target_value must be a positive integer."
            });
        }

        if (
            !isValidDate(start_date) ||
            !isValidDate(end_date) ||
            start_date > end_date
        ) {
            return res.status(400).json({
                success: false,
                message: "Valid start_date and end_date are required, and end_date must not precede start_date."
            });
        }

        const goal = await readingGoalsModel.createGoal(
            req.user.id,
            { goal_type, target_value, start_date, end_date }
        );

        res.status(201).json({
            success: true,
            message: "Reading goal created successfully.",
            data: goal
        });
    } catch (error) {
        next(error);
    }
};

// Update a goal
const updateGoal = async (req, res, next) => {
    try {
        const { id } = req.params;
        const {
            goal_type,
            target_value,
            start_date,
            end_date,
            status
        } = req.body;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid goal ID."
            });
        }

        if (
            !validGoalTypes.includes(goal_type) ||
            !Number.isSafeInteger(target_value) ||
            target_value <= 0 ||
            target_value > 4294967295 ||
            !validStatuses.includes(status) ||
            !isValidDate(start_date) ||
            !isValidDate(end_date) ||
            start_date > end_date
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid reading goal details."
            });
        }

        // Retrieve the existing goal
        const existingGoal = await readingGoalsModel.getGoalById(
            Number(id),
            req.user.id
        );

        if (!existingGoal) {
            return res.status(404).json({
                success: false,
                message: "Reading goal not found."
            });
        }

        // Prevent completion before reaching the target
        if (
            status === "completed" &&
            existingGoal.achieved_value < target_value
        ) {
            return res.status(400).json({
                success: false,
                message: "A goal cannot be completed before reaching its target."
            });
        }

        const goal = await readingGoalsModel.updateGoal(
            Number(id),
            req.user.id,
            {
                goal_type,
                target_value,
                start_date,
                end_date,
                status
            }
        );

        if (!goal) {
            return res.status(404).json({
                success: false,
                message: "Reading goal not found."
            });
        }

        res.status(200).json({
            success: true,
            message: "Reading goal updated successfully.",
            data: goal
        });
    } catch (error) {
        next(error);
    }
};

// Delete a goal
const deleteGoal = async (req, res, next) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid goal ID."
            });
        }

        const deleted = await readingGoalsModel.deleteGoal(
            Number(id),
            req.user.id
        );

        if (!deleted) {
            return res.status(404).json({
                success: false,
                message: "Reading goal not found."
            });
        }

        res.status(200).json({
            success: true,
            message: "Reading goal deleted successfully."
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    getAllGoals,
    getGoalById,
    createGoal,
    updateGoal,
    deleteGoal
};
