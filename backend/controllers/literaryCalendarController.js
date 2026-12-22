
const generalFeaturesModel = require("../models/generalFeaturesModel");

const validEventTypes = [
    "author_birthday",
    "book_anniversary",
    "literary_event",
    "other"
];

const isValidDate = (date) => {
    return (
        typeof date === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(date) &&
        Number.isFinite(Date.parse(`${date}T00:00:00Z`)) &&
        new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date
    );
};

const validateCalendarEvent = (body) => {
    if (!body || typeof body !== "object" || Array.isArray(body)) {
        return "A valid request body is required.";
    }

    if (typeof body.title !== "string" || !body.title.trim()) {
        return "Event title is required.";
    }

    if (!isValidDate(body.event_date)) {
        return "A valid event date in YYYY-MM-DD format is required.";
    }

    if (
        body.description !== undefined &&
        body.description !== null &&
        typeof body.description !== "string"
    ) {
        return "Description must be a string.";
    }

    if (
        body.event_type !== undefined &&
        !validEventTypes.includes(body.event_type)
    ) {
        return "Invalid event type.";
    }

    return null;
};

const getAllCalendarEvents = async (req, res) => {
    try {
        const { startDate, endDate } = req.query;

        if (
            (startDate && !isValidDate(startDate)) ||
            (endDate && !isValidDate(endDate))
        ) {
            return res.status(400).json({
                success: false,
                message: "Dates must use YYYY-MM-DD format."
            });
        }

        if (startDate && endDate && startDate > endDate) {
            return res.status(400).json({
                success: false,
                message: "Start date cannot be after end date."
            });
        }

        const events = await generalFeaturesModel.getAllCalendarEvents(
            startDate || null,
            endDate || null
        );

        res.status(200).json({
            success: true,
            count: events.length,
            data: events
        });
    } catch (error) {
        console.error("Get calendar events error:", error);
        res.status(500).json({
            success: false,
            message: "Failed to retrieve calendar events."
        });
    }
};

const getCalendarEventById = async (req, res) => {
    try {
        const id = Number(req.params.id);

        if (!Number.isSafeInteger(id) || id <= 0) {
            return res.status(400).json({
                success: false,
                message: "Invalid calendar event ID."
            });
        }

        const event = await generalFeaturesModel.getCalendarEventById(id);

        if (!event) {
            return res.status(404).json({
                success: false,
                message: "Calendar event not found."
            });
        }

        res.status(200).json({ success: true, data: event });
    } catch (error) {
        console.error("Get calendar event error:", error);
        res.status(500).json({
            success: false,
            message: "Failed to retrieve calendar event."
        });
    }
};

const createCalendarEvent = async (req, res) => {
    try {
        const validationError = validateCalendarEvent(req.body);

        if (validationError) {
            return res.status(400).json({
                success: false,
                message: validationError
            });
        }

        const result = await generalFeaturesModel.createCalendarEvent({
            title: req.body.title.trim(),
            description: req.body.description?.trim() || null,
            event_date: req.body.event_date,
            event_type: req.body.event_type || "other"
        });

        res.status(201).json({
            success: true,
            message: "Calendar event created successfully.",
            data: { id: result.insertId }
        });
    } catch (error) {
        console.error("Create calendar event error:", error);
        res.status(500).json({
            success: false,
            message: "Failed to create calendar event."
        });
    }
};

const updateCalendarEvent = async (req, res) => {
    try {
        const id = Number(req.params.id);

        if (!Number.isSafeInteger(id) || id <= 0) {
            return res.status(400).json({
                success: false,
                message: "Invalid calendar event ID."
            });
        }

        const validationError = validateCalendarEvent(req.body);

        if (validationError) {
            return res.status(400).json({
                success: false,
                message: validationError
            });
        }

        const existing = await generalFeaturesModel.getCalendarEventById(id);

        if (!existing) {
            return res.status(404).json({
                success: false,
                message: "Calendar event not found."
            });
        }

        await generalFeaturesModel.updateCalendarEvent(id, {
            title: req.body.title.trim(),
            description: req.body.description?.trim() || null,
            event_date: req.body.event_date,
            event_type: req.body.event_type || "other"
        });

        res.status(200).json({
            success: true,
            message: "Calendar event updated successfully."
        });
    } catch (error) {
        console.error("Update calendar event error:", error);
        res.status(500).json({
            success: false,
            message: "Failed to update calendar event."
        });
    }
};

const deleteCalendarEvent = async (req, res) => {
    try {
        const id = Number(req.params.id);

        if (!Number.isSafeInteger(id) || id <= 0) {
            return res.status(400).json({
                success: false,
                message: "Invalid calendar event ID."
            });
        }

        const existing = await generalFeaturesModel.getCalendarEventById(id);

        if (!existing) {
            return res.status(404).json({
                success: false,
                message: "Calendar event not found."
            });
        }

        await generalFeaturesModel.deleteCalendarEvent(id);

        res.status(200).json({
            success: true,
            message: "Calendar event deleted successfully."
        });
    } catch (error) {
        console.error("Delete calendar event error:", error);
        res.status(500).json({
            success: false,
            message: "Failed to delete calendar event."
        });
    }
};

module.exports = {
    getAllCalendarEvents,
    getCalendarEventById,
    createCalendarEvent,
    updateCalendarEvent,
    deleteCalendarEvent
};
