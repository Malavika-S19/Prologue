
const competitionsModel = require("../models/competitionsModel");

const isValidId = (id) =>
    Number.isSafeInteger(Number(id)) && Number(id) > 0;

const isValidDate = (value) =>
    typeof value === "string" &&
    value.trim() !== "" &&
    !Number.isNaN(Date.parse(value));

const allowedStatuses = [
    "upcoming",
    "ongoing",
    "judging",
    "completed",
    "cancelled"
];

const validateCompetition = (body) => {
    if (!body || typeof body !== "object" || Array.isArray(body)) {
        return "Invalid request body";
    }

    if (typeof body.title !== "string" || !body.title.trim()) {
        return "Competition title is required";
    }

    if (
        !isValidDate(body.start_date) ||
        !isValidDate(body.end_date) ||
        !isValidDate(body.submission_deadline)
    ) {
        return "Valid start, end and submission deadline dates are required";
    }

    const start = new Date(body.start_date);
    const end = new Date(body.end_date);
    const deadline = new Date(body.submission_deadline);

    if (end <= start) {
        return "End date must be after start date";
    }

    if (deadline < start || deadline > end) {
        return "Submission deadline must be between the competition start and end dates";
    }

    if (
        body.event_id !== undefined &&
        body.event_id !== null &&
        !isValidId(body.event_id)
    ) {
        return "Invalid event ID";
    }

    if (
        body.description !== undefined &&
        body.description !== null &&
        typeof body.description !== "string"
    ) {
        return "Description must be a string";
    }

    if (
        body.rules !== undefined &&
        body.rules !== null &&
        typeof body.rules !== "string"
    ) {
        return "Rules must be a string";
    }

    return null;
};

// Get all competitions
const getAllCompetitions = async (req, res, next) => {
    try {
        const competitions =
            await competitionsModel.getAllCompetitions();

        return res.status(200).json({
            success: true,
            count: competitions.length,
            data: competitions
        });
    } catch (error) {
        next(error);
    }
};

// Get one competition
const getCompetitionById = async (req, res, next) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid competition ID"
            });
        }

        const competition =
            await competitionsModel.getCompetitionById(Number(id));

        if (!competition) {
            return res.status(404).json({
                success: false,
                message: "Competition not found"
            });
        }

        return res.status(200).json({
            success: true,
            data: competition
        });
    } catch (error) {
        next(error);
    }
};

// Create competition
const createCompetition = async (req, res, next) => {
    try {
        const validationError = validateCompetition(req.body);

        if (validationError) {
            return res.status(400).json({
                success: false,
                message: validationError
            });
        }

        const competitionId =
            await competitionsModel.createCompetition({
                ...req.body,
                title: req.body.title.trim(),
                event_id: req.body.event_id == null
                    ? null
                    : Number(req.body.event_id),
                created_by: req.user.id
            });

        return res.status(201).json({
            success: true,
            message: "Competition created successfully",
            data: { id: competitionId }
        });
    } catch (error) {
        next(error);
    }
};

// Update competition
const updateCompetition = async (req, res, next) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid competition ID"
            });
        }

        const validationError = validateCompetition(req.body);

        if (validationError) {
            return res.status(400).json({
                success: false,
                message: validationError
            });
        }

        if (
            req.body.status !== undefined &&
            !allowedStatuses.includes(req.body.status)
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid competition status"
            });
        }

        const existingCompetition =
            await competitionsModel.getCompetitionById(Number(id));

        if (!existingCompetition) {
            return res.status(404).json({
                success: false,
                message: "Competition not found"
            });
        }

        const affectedRows =
            await competitionsModel.updateCompetition(
                Number(id),
                {
                    ...req.body,
                    title: req.body.title.trim(),
                    event_id: req.body.event_id == null
                        ? null
                        : Number(req.body.event_id),
                    status: req.body.status || existingCompetition.status
                }
            );

        // The model may return 0 when the submitted values are unchanged.
        // The existence check above confirms that the competition exists.
        return res.status(200).json({
            success: true,
            message: "Competition updated successfully",
            changed: Boolean(affectedRows)
        });
    } catch (error) {
        next(error);
    }
};

// Delete competition
const deleteCompetition = async (req, res, next) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid competition ID"
            });
        }

        const affectedRows =
            await competitionsModel.deleteCompetition(Number(id));

        if (!affectedRows) {
            return res.status(404).json({
                success: false,
                message: "Competition not found"
            });
        }

        return res.status(200).json({
            success: true,
            message: "Competition deleted successfully"
        });
    } catch (error) {
        next(error);
    }
};

// Submit an entry
const submitEntry = async (req, res, next) => {
    try {
        const { competitionId } = req.params;
        const {
            title,
            description,
            submission_text,
            submission_url
        } = req.body || {};

        if (!isValidId(competitionId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid competition ID"
            });
        }

        if (typeof title !== "string" || !title.trim()) {
            return res.status(400).json({
                success: false,
                message: "Entry title is required"
            });
        }

        if (
            description !== undefined &&
            description !== null &&
            typeof description !== "string"
        ) {
            return res.status(400).json({
                success: false,
                message: "Description must be a string"
            });
        }

        if (
            submission_text !== undefined &&
            submission_text !== null &&
            typeof submission_text !== "string"
        ) {
            return res.status(400).json({
                success: false,
                message: "Submission text must be a string"
            });
        }

        if (
            submission_url !== undefined &&
            submission_url !== null &&
            typeof submission_url !== "string"
        ) {
            return res.status(400).json({
                success: false,
                message: "Submission URL must be a string"
            });
        }

        const hasText =
            typeof submission_text === "string" &&
            submission_text.trim() !== "";

        const hasUrl =
            typeof submission_url === "string" &&
            submission_url.trim() !== "";

        if (!hasText && !hasUrl) {
            return res.status(400).json({
                success: false,
                message: "Provide submission text or a submission URL"
            });
        }

        let validatedUrl = null;

        if (hasUrl) {
            try {
                validatedUrl = new URL(submission_url.trim());

                if (!["http:", "https:"].includes(validatedUrl.protocol)) {
                    throw new Error("Invalid URL protocol");
                }
            } catch {
                return res.status(400).json({
                    success: false,
                    message: "Please provide a valid HTTP or HTTPS URL"
                });
            }
        }

        const competition =
            await competitionsModel.getCompetitionById(
                Number(competitionId)
            );

        if (!competition) {
            return res.status(404).json({
                success: false,
                message: "Competition not found"
            });
        }

        const now = Date.now();
        const startTime = new Date(competition.start_date).getTime();
        const endTime = new Date(competition.end_date).getTime();
        const deadlineTime =
            new Date(competition.submission_deadline).getTime();

        if (
            competition.status !== "ongoing" ||
            !Number.isFinite(startTime) ||
            !Number.isFinite(endTime) ||
            !Number.isFinite(deadlineTime) ||
            now < startTime ||
            now >= endTime ||
            now >= deadlineTime
        ) {
            return res.status(400).json({
                success: false,
                message: "Submissions are currently closed"
            });
        }

        const entryId = await competitionsModel.submitEntry({
            competition_id: Number(competitionId),
            user_id: req.user.id,
            title: title.trim(),
            description:
                typeof description === "string" && description.trim()
                    ? description.trim()
                    : null,
            submission_text: hasText ? submission_text.trim() : null,
            submission_url: hasUrl ? submission_url.trim() : null
        });

        return res.status(201).json({
            success: true,
            message: "Entry submitted successfully",
            data: { id: entryId }
        });
    } catch (error) {
        if (error.code === "ER_DUP_ENTRY") {
            return res.status(409).json({
                success: false,
                message: "You have already submitted an entry"
            });
        }

        next(error);
    }
};

// View entries for a competition
const getCompetitionEntries = async (req, res, next) => {
    try {
        const { competitionId } = req.params;

        if (!isValidId(competitionId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid competition ID"
            });
        }

        const competition =
            await competitionsModel.getCompetitionById(
                Number(competitionId)
            );

        if (!competition) {
            return res.status(404).json({
                success: false,
                message: "Competition not found"
            });
        }

        const entries =
            await competitionsModel.getCompetitionEntries(
                Number(competitionId)
            );

        return res.status(200).json({
            success: true,
            count: entries.length,
            data: entries
        });
    } catch (error) {
        next(error);
    }
};

// Withdraw own entry
const withdrawEntry = async (req, res, next) => {
    try {
        const { competitionId } = req.params;

        if (!isValidId(competitionId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid competition ID"
            });
        }

        const affectedRows =
            await competitionsModel.withdrawEntry(
                Number(competitionId),
                req.user.id
            );

        if (!affectedRows) {
            return res.status(404).json({
                success: false,
                message: "No active entry found to withdraw"
            });
        }

        return res.status(200).json({
            success: true,
            message: "Entry withdrawn successfully"
        });
    } catch (error) {
        next(error);
    }
};

// Publish a competition result
const publishResult = async (req, res, next) => {
    try {
        const { competitionId } = req.params;
        const {
            entry_id,
            rank_position,
            score,
            remarks
        } = req.body || {};

        if (!isValidId(competitionId) || !isValidId(entry_id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid competition or entry ID"
            });
        }

        if (
            !Number.isSafeInteger(Number(rank_position)) ||
            Number(rank_position) <= 0
        ) {
            return res.status(400).json({
                success: false,
                message: "Rank must be a positive integer"
            });
        }

        if (
            score !== undefined &&
            score !== null &&
            (
                !Number.isFinite(Number(score)) ||
                Number(score) < 0 ||
                Number(score) > 999999.99 ||
                !/^\d+(\.\d{1,2})?$/.test(String(score))
            )
        ) {
            return res.status(400).json({
                success: false,
                message: "Score must be a non-negative number with up to two decimal places"
            });
        }

        if (
            remarks !== undefined &&
            remarks !== null &&
            typeof remarks !== "string"
        ) {
            return res.status(400).json({
                success: false,
                message: "Remarks must be a string"
            });
        }

        const competition =
            await competitionsModel.getCompetitionById(
                Number(competitionId)
            );

        if (!competition) {
            return res.status(404).json({
                success: false,
                message: "Competition not found"
            });
        }

        if (!["judging", "completed"].includes(competition.status)) {
            return res.status(400).json({
                success: false,
                message: "Results can only be published during judging or after the competition is completed"
            });
        }

        const resultId = await competitionsModel.publishResult({
            competition_id: Number(competitionId),
            entry_id: Number(entry_id),
            rank_position: Number(rank_position),
            score: score == null ? null : Number(score),
            remarks:
                typeof remarks === "string" && remarks.trim()
                    ? remarks.trim()
                    : null
        });

        if (!resultId) {
            return res.status(400).json({
                success: false,
                message: "Entry not found, withdrawn, or not eligible for results"
            });
        }

        return res.status(201).json({
            success: true,
            message: "Competition result published successfully",
            data: { id: resultId }
        });
    } catch (error) {
        if (error.code === "ER_DUP_ENTRY") {
            return res.status(409).json({
                success: false,
                message: "This entry or rank already has a result"
            });
        }

        next(error);
    }
};

// Get competition results
const getCompetitionResults = async (req, res, next) => {
    try {
        const { competitionId } = req.params;

        if (!isValidId(competitionId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid competition ID"
            });
        }

        const competition =
            await competitionsModel.getCompetitionById(
                Number(competitionId)
            );

        if (!competition) {
            return res.status(404).json({
                success: false,
                message: "Competition not found"
            });
        }

        const results =
            await competitionsModel.getCompetitionResults(
                Number(competitionId)
            );

        return res.status(200).json({
            success: true,
            count: results.length,
            data: results
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    getAllCompetitions,
    getCompetitionById,
    createCompetition,
    updateCompetition,
    deleteCompetition,
    submitEntry,
    getCompetitionEntries,
    withdrawEntry,
    publishResult,
    getCompetitionResults
};
