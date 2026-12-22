
const generalFeaturesModel = require("../models/generalFeaturesModel");

const validTypes = ["book", "thought"];

const getUserFavourites = async (req, res) => {
    try {
        const { type } = req.query;

        if (type && !validTypes.includes(type)) {
            return res.status(400).json({
                success: false,
                message: "Favourite type must be book or thought."
            });
        }

        const favourites = await generalFeaturesModel.getUserFavourites(
            req.user.id,
            type || null
        );

        res.status(200).json({
            success: true,
            count: favourites.length,
            data: favourites
        });
    } catch (error) {
        console.error("Get favourites error:", error);
        res.status(500).json({
            success: false,
            message: "Failed to retrieve favourites."
        });
    }
};

const addFavourite = async (req, res) => {
    try {
        const { favourite_type, favourite_id } = req.body;

        if (!validTypes.includes(favourite_type)) {
            return res.status(400).json({
                success: false,
                message: "Favourite type must be book or thought."
            });
        }

        if (
            !Number.isSafeInteger(Number(favourite_id)) ||
            Number(favourite_id) <= 0
        ) {
            return res.status(400).json({
                success: false,
                message: "A valid favourite ID is required."
            });
        }

        const result = await generalFeaturesModel.addFavourite(
            req.user.id,
            favourite_type,
            Number(favourite_id)
        );

        res.status(201).json({
            success: true,
            message: "Favourite added successfully.",
            data: { id: result.insertId }
        });
    } catch (error) {
        if (error.code === "FAVOURITE_TARGET_NOT_FOUND") {
            return res.status(404).json({
                success: false,
                message: "The book or thought was not found."
            });
        }

        if (error.code === "ER_DUP_ENTRY") {
            return res.status(409).json({
                success: false,
                message: "This item is already in your favourites."
            });
        }

        console.error("Add favourite error:", error);
        res.status(500).json({
            success: false,
            message: "Failed to add favourite."
        });
    }
};

const removeFavourite = async (req, res) => {
    try {
        const { favourite_type, favourite_id } = req.body;

        if (!validTypes.includes(favourite_type)) {
            return res.status(400).json({
                success: false,
                message: "Favourite type must be book or thought."
            });
        }

        if (
            !Number.isSafeInteger(Number(favourite_id)) ||
            Number(favourite_id) <= 0
        ) {
            return res.status(400).json({
                success: false,
                message: "A valid favourite ID is required."
            });
        }

        const result = await generalFeaturesModel.removeFavourite(
            req.user.id,
            favourite_type,
            Number(favourite_id)
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                success: false,
                message: "Favourite not found."
            });
        }

        res.status(200).json({
            success: true,
            message: "Favourite removed successfully."
        });
    } catch (error) {
        console.error("Remove favourite error:", error);
        res.status(500).json({
            success: false,
            message: "Failed to remove favourite."
        });
    }
};

module.exports = {
    getUserFavourites,
    addFavourite,
    removeFavourite
};
