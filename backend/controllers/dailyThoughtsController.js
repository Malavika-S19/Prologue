
const generalFeaturesModel = require("../models/generalFeaturesModel");

const getAllDailyThoughts = async (req, res) => {
    try {
        const { date } = req.query;

        const thoughts = await generalFeaturesModel.getAllDailyThoughts(date || null);

        res.status(200).json({
            success: true,
            count: thoughts.length,
            data: thoughts
        });
    } catch (error) {
        console.error("Get daily thoughts error:", error);
        res.status(500).json({
            success: false,
            message: "Failed to retrieve daily thoughts."
        });
    }
};

const getDailyThoughtById = async (req, res) => {
    try {
        const id = Number(req.params.id);

        if (!Number.isSafeInteger(id) || id <= 0) {
            return res.status(400).json({
                success: false,
                message: "Invalid thought ID."
            });
        }

        const thought = await generalFeaturesModel.getDailyThoughtById(id);

        if (!thought) {
            return res.status(404).json({
                success: false,
                message: "Daily thought not found."
            });
        }

        res.status(200).json({ success: true, data: thought });
    } catch (error) {
        console.error("Get daily thought error:", error);
        res.status(500).json({
            success: false,
            message: "Failed to retrieve daily thought."
        });
    }
};

const validateThought = (body) => {
    if (!body || typeof body !== "object" || Array.isArray(body)) {
        return "A valid request body is required.";
    }

    if (typeof body.thought_text !== "string" || !body.thought_text.trim()) {
        return "Thought text is required.";
    }

    if (
        body.author !== undefined &&
        body.author !== null &&
        typeof body.author !== "string"
    ) {
        return "Author must be a string.";
    }

    if (
        typeof body.thought_date !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(body.thought_date) ||
        !Number.isFinite(Date.parse(`${body.thought_date}T00:00:00Z`)) ||
        new Date(`${body.thought_date}T00:00:00Z`).toISOString().slice(0, 10) !== body.thought_date
    ) {
        return "A valid thought date in YYYY-MM-DD format is required.";
    }

    return null;
};

const createDailyThought = async (req, res) => {
    try {
        const validationError = validateThought(req.body);

        if (validationError) {
            return res.status(400).json({
                success: false,
                message: validationError
            });
        }

        const result = await generalFeaturesModel.createDailyThought({
            thought_text: req.body.thought_text.trim(),
            author: req.body.author?.trim() || null,
            thought_date: req.body.thought_date
        });

        res.status(201).json({
            success: true,
            message: "Daily thought created successfully.",
            data: { id: result.insertId }
        });
    } catch (error) {
        if (error.code === "ER_DUP_ENTRY") {
            return res.status(409).json({
                success: false,
                message: "A thought already exists for this date."
            });
        }

        console.error("Create daily thought error:", error);
        res.status(500).json({
            success: false,
            message: "Failed to create daily thought."
        });
    }
};

const updateDailyThought = async (req, res) => {
    try {
        const id = Number(req.params.id);

        if (!Number.isSafeInteger(id) || id <= 0) {
            return res.status(400).json({
                success: false,
                message: "Invalid thought ID."
            });
        }

        const validationError = validateThought(req.body);

        if (validationError) {
            return res.status(400).json({
                success: false,
                message: validationError
            });
        }

        const existing = await generalFeaturesModel.getDailyThoughtById(id);

        if (!existing) {
            return res.status(404).json({
                success: false,
                message: "Daily thought not found."
            });
        }

        await generalFeaturesModel.updateDailyThought(id, {
            thought_text: req.body.thought_text.trim(),
            author: req.body.author?.trim() || null,
            thought_date: req.body.thought_date
        });

        res.status(200).json({
            success: true,
            message: "Daily thought updated successfully."
        });
    } catch (error) {
        if (error.code === "ER_DUP_ENTRY") {
            return res.status(409).json({
                success: false,
                message: "A thought already exists for this date."
            });
        }

        console.error("Update daily thought error:", error);
        res.status(500).json({
            success: false,
            message: "Failed to update daily thought."
        });
    }
};

const deactivateDailyThought = async (req, res) => {
    try {
        const id = Number(req.params.id);

        if (!Number.isSafeInteger(id) || id <= 0) {
            return res.status(400).json({
                success: false,
                message: "Invalid thought ID."
            });
        }

        const existing = await generalFeaturesModel.getDailyThoughtById(id);

        if (!existing) {
            return res.status(404).json({
                success: false,
                message: "Daily thought not found."
            });
        }

        await generalFeaturesModel.deactivateDailyThought(id);

        res.status(200).json({
            success: true,
            message: "Daily thought deactivated successfully."
        });
    } catch (error) {
        console.error("Deactivate daily thought error:", error);
        res.status(500).json({
            success: false,
            message: "Failed to deactivate daily thought."
        });
    }
};

module.exports = {
    getAllDailyThoughts,
    getDailyThoughtById,
    createDailyThought,
    updateDailyThought,
    deactivateDailyThought
};
