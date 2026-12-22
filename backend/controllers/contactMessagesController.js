
const generalFeaturesModel = require("../models/generalFeaturesModel");

const validStatuses = ["new", "read", "replied", "closed"];

const createContactMessage = async (req, res) => {
    try {
        const { name, email, subject, message } = req.body || {};

        if (
            typeof name !== "string" || !name.trim() ||
            typeof email !== "string" || !email.trim() ||
            typeof subject !== "string" || !subject.trim() ||
            typeof message !== "string" || !message.trim()
        ) {
            return res.status(400).json({
                success: false,
                message: "Name, email, subject and message are required."
            });
        }

        if (name.trim().length > 150) {
            return res.status(400).json({
                success: false,
                message: "Name cannot exceed 150 characters."
            });
        }

        if (email.trim().length > 255 ||
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
            return res.status(400).json({
                success: false,
                message: "Please provide a valid email address."
            });
        }

        if (subject.trim().length > 255) {
            return res.status(400).json({
                success: false,
                message: "Subject cannot exceed 255 characters."
            });
        }

        const result = await generalFeaturesModel.createContactMessage({
            user_id: req.user?.id || null,
            name: name.trim(),
            email: email.trim(),
            subject: subject.trim(),
            message: message.trim()
        });

        res.status(201).json({
            success: true,
            message: "Your message has been submitted successfully.",
            data: { id: result.insertId }
        });
    } catch (error) {
        console.error("Create contact message error:", error);
        res.status(500).json({
            success: false,
            message: "Failed to submit your message."
        });
    }
};

const getAllContactMessages = async (req, res) => {
    try {
        const { status } = req.query;

        if (status && !validStatuses.includes(status)) {
            return res.status(400).json({
                success: false,
                message: "Invalid contact message status."
            });
        }

        const messages = await generalFeaturesModel.getAllContactMessages(
            status || null
        );

        res.status(200).json({
            success: true,
            count: messages.length,
            data: messages
        });
    } catch (error) {
        console.error("Get contact messages error:", error);
        res.status(500).json({
            success: false,
            message: "Failed to retrieve contact messages."
        });
    }
};

const updateContactMessageStatus = async (req, res) => {
    try {
        const id = Number(req.params.id);
        const { status } = req.body || {};

        if (!Number.isSafeInteger(id) || id <= 0) {
            return res.status(400).json({
                success: false,
                message: "Invalid contact message ID."
            });
        }

        if (!validStatuses.includes(status)) {
            return res.status(400).json({
                success: false,
                message: "Invalid contact message status."
            });
        }

        const existing = await generalFeaturesModel.getContactMessageById(id);

        if (!existing) {
            return res.status(404).json({
                success: false,
                message: "Contact message not found."
            });
        }

        await generalFeaturesModel.updateContactMessageStatus(id, status);

        res.status(200).json({
            success: true,
            message: "Contact message status updated successfully."
        });
    } catch (error) {
        console.error("Update contact message status error:", error);
        res.status(500).json({
            success: false,
            message: "Failed to update contact message status."
        });
    }
};

module.exports = {
    createContactMessage,
    getAllContactMessages,
    updateContactMessageStatus
};
