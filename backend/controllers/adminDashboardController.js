"use strict";

const {
    getDashboard
} = require("../models/adminDashboardModel");

async function dashboard(req, res, next) {
    try {
        if (Object.keys(req.query).length !== 0) {
            return res.status(400).json({
                success: false,
                message: "Invalid dashboard query."
            });
        }

        const result = await getDashboard(
            String(req.user.id)
        );

        return res.status(200).json({
            success: true,
            data: result
        });

    } catch (error) {
        if (error.code === "ADMIN_FORBIDDEN") {
            return res.status(403).json({
                success: false,
                message: "Administrator access required."
            });
        }

        return next(error);
    }
}

module.exports = {
    dashboard
};
