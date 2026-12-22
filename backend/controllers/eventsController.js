
const eventsModel = require("../models/eventsModel");

const isValidId = (id) =>
    Number.isSafeInteger(Number(id)) && Number(id) > 0;

const isValidDate = (value) =>
    typeof value === "string" &&
    !Number.isNaN(Date.parse(value));

const validateEvent = (body) => {
    if (!body || typeof body !== "object" || Array.isArray(body)) {
        return "Invalid event data";
    }

    const {
        title,
        start_date,
        end_date,
        registration_deadline,
        capacity,
        description,
        event_type,
        location
    } = body;

    if (typeof title !== "string" || !title.trim()) {
        return "Event title is required";
    }

    if (title.trim().length > 255) {
        return "Event title must not exceed 255 characters";
    }

    if (!isValidDate(start_date) || !isValidDate(end_date)) {
        return "Valid start and end dates are required";
    }

    const start = new Date(start_date);
    const end = new Date(end_date);

    if (end <= start) {
        return "End date must be after start date";
    }

    if (
        registration_deadline !== undefined &&
        registration_deadline !== null &&
        registration_deadline !== "" &&
        !isValidDate(registration_deadline)
    ) {
        return "Invalid registration deadline";
    }

    if (
        registration_deadline &&
        new Date(registration_deadline) > start
    ) {
        return "Registration deadline must be on or before the event start date";
    }

    if (
        capacity !== undefined &&
        capacity !== null &&
        (!Number.isSafeInteger(Number(capacity)) ||
            Number(capacity) <= 0)
    ) {
        return "Capacity must be a positive integer";
    }

    if (
        description !== undefined &&
        description !== null &&
        typeof description !== "string"
    ) {
        return "Description must be text";
    }

    if (
        event_type !== undefined &&
        event_type !== null &&
        typeof event_type !== "string"
    ) {
        return "Event type must be text";
    }

    if (
        location !== undefined &&
        location !== null &&
        typeof location !== "string"
    ) {
        return "Location must be text";
    }

    return null;
};

// Get all events
const getAllEvents = async (req, res, next) => {
    try {
        const events = await eventsModel.getAllEvents();

        return res.status(200).json({
            success: true,
            count: events.length,
            data: events
        });
    } catch (error) {
        next(error);
    }
};

// Get one event
const getEventById = async (req, res, next) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid event ID"
            });
        }

        const event = await eventsModel.getEventById(Number(id));

        if (!event) {
            return res.status(404).json({
                success: false,
                message: "Event not found"
            });
        }

        return res.status(200).json({
            success: true,
            data: event
        });
    } catch (error) {
        next(error);
    }
};

// Create event
const createEvent = async (req, res, next) => {
    try {
        const validationError = validateEvent(req.body);

        if (validationError) {
            return res.status(400).json({
                success: false,
                message: validationError
            });
        }

        const eventId = await eventsModel.createEvent({
            ...req.body,
            title: req.body.title.trim(),
            capacity: req.body.capacity == null
                ? null
                : Number(req.body.capacity),
            registration_deadline:
                req.body.registration_deadline || null,
            created_by: req.user.id
        });

        return res.status(201).json({
            success: true,
            message: "Event created successfully",
            data: { id: eventId }
        });
    } catch (error) {
        next(error);
    }
};

// Update event (full replacement)
const updateEvent = async (req, res, next) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid event ID"
            });
        }

        const validationError = validateEvent(req.body);

        if (validationError) {
            return res.status(400).json({
                success: false,
                message: validationError
            });
        }

        const allowedStatuses = [
            "upcoming",
            "ongoing",
            "completed",
            "cancelled"
        ];

        if (
            req.body.status !== undefined &&
            !allowedStatuses.includes(req.body.status)
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid event status"
            });
        }

        const existingEvent = await eventsModel.getEventById(Number(id));

        if (!existingEvent) {
            return res.status(404).json({
                success: false,
                message: "Event not found"
            });
        }

        await eventsModel.updateEvent(Number(id), {
            ...req.body,
            title: req.body.title.trim(),
            capacity: req.body.capacity == null
                ? null
                : Number(req.body.capacity),
            registration_deadline:
                req.body.registration_deadline || null,
            status: req.body.status || "upcoming"
        });

        return res.status(200).json({
            success: true,
            message: "Event updated successfully"
        });
    } catch (error) {
        next(error);
    }
};

// Delete event
const deleteEvent = async (req, res, next) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid event ID"
            });
        }

        const affectedRows = await eventsModel.deleteEvent(Number(id));

        if (!affectedRows) {
            return res.status(404).json({
                success: false,
                message: "Event not found"
            });
        }

        return res.status(200).json({
            success: true,
            message: "Event deleted successfully"
        });
    } catch (error) {
        next(error);
    }
};

// Register for an event
const registerForEvent = async (req, res, next) => {
    try {
        const { eventId } = req.params;

        if (!isValidId(eventId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid event ID"
            });
        }

        const registrationId = await eventsModel.registerForEvent(
            Number(eventId),
            req.user.id
        );

        return res.status(201).json({
            success: true,
            message: "Registered successfully",
            data: { id: registrationId }
        });
    } catch (error) {
        const registrationErrors = {
            EVENT_NOT_FOUND: {
                status: 404,
                message: "Event not found"
            },
            EVENT_NOT_OPEN: {
                status: 400,
                message: "Registration is not available for this event"
            },
            EVENT_ALREADY_STARTED: {
                status: 400,
                message: "This event has already started"
            },
            REGISTRATION_CLOSED: {
                status: 400,
                message: "The registration deadline has passed"
            },
            ALREADY_REGISTERED: {
                status: 409,
                message: "You are already registered for this event"
            },
            EVENT_FULL: {
                status: 409,
                message: "This event has reached its registration capacity"
            }
        };

        const knownError = registrationErrors[error.message];

        if (knownError) {
            return res.status(knownError.status).json({
                success: false,
                message: knownError.message
            });
        }

        if (error.code === "ER_DUP_ENTRY") {
            return res.status(409).json({
                success: false,
                message: "You are already registered for this event"
            });
        }

        next(error);
    }
};

// View event registrations (admin)
const getEventRegistrations = async (req, res, next) => {
    try {
        const { eventId } = req.params;

        if (!isValidId(eventId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid event ID"
            });
        }

        const event = await eventsModel.getEventById(Number(eventId));

        if (!event) {
            return res.status(404).json({
                success: false,
                message: "Event not found"
            });
        }

        const registrations =
            await eventsModel.getEventRegistrations(Number(eventId));

        return res.status(200).json({
            success: true,
            count: registrations.length,
            data: registrations
        });
    } catch (error) {
        next(error);
    }
};

// Cancel own event registration
const cancelEventRegistration = async (req, res, next) => {
    try {
        const { eventId } = req.params;

        if (!isValidId(eventId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid event ID"
            });
        }

        const event = await eventsModel.getEventById(Number(eventId));

        if (!event) {
            return res.status(404).json({
                success: false,
                message: "Event not found"
            });
        }

        const affectedRows = await eventsModel.cancelEventRegistration(
            Number(eventId),
            req.user.id
        );

        if (!affectedRows) {
            return res.status(404).json({
                success: false,
                message: "Active registration not found"
            });
        }

        return res.status(200).json({
            success: true,
            message: "Registration cancelled successfully"
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    getAllEvents,
    getEventById,
    createEvent,
    updateEvent,
    deleteEvent,
    registerForEvent,
    getEventRegistrations,
    cancelEventRegistration
};
