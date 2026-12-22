
const db = require("../config/db");

// Create a competition
const createCompetition = async (data) => {
    const {
        event_id,
        title,
        description,
        rules,
        start_date,
        end_date,
        submission_deadline,
        created_by
    } = data;

    const [result] = await db.execute(
        `INSERT INTO competitions
        (event_id, title, description, rules, start_date, end_date,
         submission_deadline, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            event_id || null,
            title,
            description || null,
            rules || null,
            start_date,
            end_date,
            submission_deadline,
            created_by
        ]
    );

    return result.insertId;
};

// Get all competitions
const getAllCompetitions = async () => {
    const [rows] = await db.execute(
        `SELECT c.*, e.title AS event_title
         FROM competitions c
         LEFT JOIN events e ON c.event_id = e.id
         ORDER BY c.start_date ASC`
    );

    return rows;
};

// Get competition by ID
const getCompetitionById = async (id) => {
    const [rows] = await db.execute(
        `SELECT c.*, e.title AS event_title
         FROM competitions c
         LEFT JOIN events e ON c.event_id = e.id
         WHERE c.id = ?`,
        [id]
    );

    return rows[0];
};

// Update competition
const updateCompetition = async (id, data) => {
    const {
        event_id,
        title,
        description,
        rules,
        start_date,
        end_date,
        submission_deadline,
        status
    } = data;

    const [result] = await db.execute(
        `UPDATE competitions
         SET event_id = ?, title = ?, description = ?, rules = ?,
             start_date = ?, end_date = ?, submission_deadline = ?,
             status = ?
         WHERE id = ?`,
        [
            event_id || null,
            title,
            description || null,
            rules || null,
            start_date,
            end_date,
            submission_deadline,
            status || "upcoming",
            id
        ]
    );

    return result.affectedRows;
};

// Delete competition
const deleteCompetition = async (id) => {
    const [result] = await db.execute(
        `DELETE FROM competitions WHERE id = ?`,
        [id]
    );

    return result.affectedRows;
};

// Submit a competition entry
const submitEntry = async (data) => {
    const {
        competition_id,
        user_id,
        title,
        description,
        submission_text,
        submission_url
    } = data;

    const [result] = await db.execute(
        `INSERT INTO competition_entries
        (competition_id, user_id, title, description,
         submission_text, submission_url)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
            competition_id,
            user_id,
            title,
            description || null,
            submission_text || null,
            submission_url || null
        ]
    );

    return result.insertId;
};

// Get entries for a competition
const getCompetitionEntries = async (competitionId) => {
    const [rows] = await db.execute(
        `SELECT id, competition_id, user_id, title, description,
                submission_text, submission_url, status, submitted_at
         FROM competition_entries
         WHERE competition_id = ?
         ORDER BY submitted_at ASC`,
        [competitionId]
    );

    return rows;
};

// Get a user's entry for a competition
const getUserEntry = async (competitionId, userId) => {
    const [rows] = await db.execute(
        `SELECT *
         FROM competition_entries
         WHERE competition_id = ? AND user_id = ?`,
        [competitionId, userId]
    );

    return rows[0];
};

// Withdraw an entry
const withdrawEntry = async (competitionId, userId) => {
    const [result] = await db.execute(
        `UPDATE competition_entries
         SET status = 'withdrawn'
         WHERE competition_id = ?
           AND user_id = ?
           AND status = 'submitted'`,
        [competitionId, userId]
    );

    return result.affectedRows;
};

// Publish a competition result
const publishResult = async (data) => {
    const {
        competition_id,
        entry_id,
        rank_position,
        score,
        remarks
    } = data;

    const [result] = await db.execute(
        `INSERT INTO competition_results
        (competition_id, entry_id, rank_position, score, remarks)
         SELECT ?, ce.id, ?, ?, ?
         FROM competition_entries ce
         WHERE ce.id = ?
           AND ce.competition_id = ?
           AND ce.status = 'submitted'`,
        [
            competition_id,
            rank_position,
            score == null ? null : score,
            remarks || null,
            entry_id,
            competition_id
        ]
    );

    return result.affectedRows ? result.insertId : null;
};

// Get published results
const getCompetitionResults = async (competitionId) => {
    const [rows] = await db.execute(
        `SELECT cr.*, ce.title AS entry_title
         FROM competition_results cr
         JOIN competition_entries ce ON cr.entry_id = ce.id
         WHERE cr.competition_id = ?
         ORDER BY cr.rank_position ASC`,
        [competitionId]
    );

    return rows;
};

module.exports = {
    createCompetition,
    getAllCompetitions,
    getCompetitionById,
    updateCompetition,
    deleteCompetition,
    submitEntry,
    getCompetitionEntries,
    getUserEntry,
    withdrawEntry,
    publishResult,
    getCompetitionResults
};
