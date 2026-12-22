
const achievementsModel = require("../models/achievementsModel");

const isValidId = (id) => {
    const value = Number(id);
    return Number.isSafeInteger(value) && value > 0;
};

// Get all available achievements
const getAllAchievements = async (req, res, next) => {
    try {
        const achievements = await achievementsModel.getAllAchievements();

        res.status(200).json({
            success: true,
            count: achievements.length,
            data: achievements
        });
    } catch (error) {
        next(error);
    }
};

// Get achievements earned by logged-in user
const getUserAchievements = async (req, res, next) => {
    try {
        const achievements = await achievementsModel.getUserAchievements(
            req.user.id
        );

        res.status(200).json({
            success: true,
            count: achievements.length,
            data: achievements
        });
    } catch (error) {
        next(error);
    }
};

// Get achievement details by ID
const getAchievementById = async (req, res, next) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid achievement ID."
            });
        }

        const achievement = await achievementsModel.getAchievementById(
            Number(id)
        );

        if (!achievement) {
            return res.status(404).json({
                success: false,
                message: "Achievement not found."
            });
        }

        res.status(200).json({
            success: true,
            data: achievement
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    getAllAchievements,
    getUserAchievements,
    getAchievementById
};
