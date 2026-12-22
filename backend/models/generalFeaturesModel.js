
const db = require("../config/db");

// ==========================================
// DAILY THOUGHTS
// ==========================================

const getAllDailyThoughts = async (date = null) => {
    let query = `
        SELECT *
        FROM daily_thoughts
        WHERE is_active = TRUE
    `;
    const params = [];

    if (date) {
        query += " AND thought_date = ?";
        params.push(date);
    }

    query += " ORDER BY thought_date DESC";

    const [rows] = await db.execute(query, params);
    return rows;
};

const getDailyThoughtById = async (id) => {
    const [rows] = await db.execute(
        `SELECT * FROM daily_thoughts
         WHERE id = ? AND is_active = TRUE`,
        [id]
    );

    return rows[0] || null;
};

const createDailyThought = async (thought) => {
    const [result] = await db.execute(
        `INSERT INTO daily_thoughts
         (thought_text, author, thought_date)
         VALUES (?, ?, ?)`,
        [
            thought.thought_text,
            thought.author || null,
            thought.thought_date
        ]
    );

    return result;
};

const updateDailyThought = async (id, thought) => {
    const [result] = await db.execute(
        `UPDATE daily_thoughts
         SET thought_text = ?, author = ?, thought_date = ?
         WHERE id = ? AND is_active = TRUE`,
        [
            thought.thought_text,
            thought.author || null,
            thought.thought_date,
            id
        ]
    );

    return result;
};

// Soft delete: keeps the thought in the database.
const deactivateDailyThought = async (id) => {
    const [result] = await db.execute(
        `UPDATE daily_thoughts
         SET is_active = FALSE
         WHERE id = ?`,
        [id]
    );

    return result;
};


// ==========================================
// USER FAVOURITES
// ==========================================

const getUserFavourites = async (userId, favouriteType = null) => {
    let query = `
        SELECT
            uf.id,
            uf.user_id,
            uf.favourite_type,
            uf.favourite_id,
            uf.created_at,

            b.title AS book_title,
            b.author AS book_author,
            b.cover_image_url AS book_cover,

            dt.thought_text,
            dt.author AS thought_author,
            dt.thought_date

        FROM user_favourites uf

        LEFT JOIN books b
            ON uf.favourite_type = 'book'
            AND uf.favourite_id = b.id

        LEFT JOIN daily_thoughts dt
            ON uf.favourite_type = 'thought'
            AND uf.favourite_id = dt.id

        WHERE uf.user_id = ?
    `;

    const params = [userId];

    if (favouriteType) {
        query += " AND uf.favourite_type = ?";
        params.push(favouriteType);
    }

    query += " ORDER BY uf.created_at DESC";

    const [rows] = await db.execute(query, params);
    return rows;
};

const checkFavouriteTarget = async (favouriteType, favouriteId) => {
    let query;

    if (favouriteType === "book") {
        query = "SELECT id FROM books WHERE id = ? AND is_active = TRUE";
    } else if (favouriteType === "thought") {
        query = `
            SELECT id FROM daily_thoughts
            WHERE id = ? AND is_active = TRUE
        `;
    } else {
        return false;
    }

    const [rows] = await db.execute(query, [favouriteId]);
    return rows.length > 0;
};

const addFavourite = async (userId, favouriteType, favouriteId) => {
    const targetExists = await checkFavouriteTarget(
        favouriteType,
        favouriteId
    );

    if (!targetExists) {
        const error = new Error("Favourite item not found.");
        error.code = "FAVOURITE_TARGET_NOT_FOUND";
        throw error;
    }

    const [result] = await db.execute(
        `INSERT INTO user_favourites
         (user_id, favourite_type, favourite_id)
         VALUES (?, ?, ?)`,
        [userId, favouriteType, favouriteId]
    );

    return result;
};

const removeFavourite = async (userId, favouriteType, favouriteId) => {
    const [result] = await db.execute(
        `DELETE FROM user_favourites
         WHERE user_id = ?
         AND favourite_type = ?
         AND favourite_id = ?`,
        [userId, favouriteType, favouriteId]
    );

    return result;
};


// ==========================================
// LITERARY CALENDAR
// ==========================================

const getAllCalendarEvents = async (startDate = null, endDate = null) => {
    let query = "SELECT * FROM literary_calendar WHERE 1 = 1";
    const params = [];

    if (startDate) {
        query += " AND event_date >= ?";
        params.push(startDate);
    }

    if (endDate) {
        query += " AND event_date <= ?";
        params.push(endDate);
    }

    query += " ORDER BY event_date ASC";

    const [rows] = await db.execute(query, params);
    return rows;
};

const getCalendarEventById = async (id) => {
    const [rows] = await db.execute(
        "SELECT * FROM literary_calendar WHERE id = ?",
        [id]
    );

    return rows[0] || null;
};

const createCalendarEvent = async (event) => {
    const [result] = await db.execute(
        `INSERT INTO literary_calendar
         (title, description, event_date, event_type)
         VALUES (?, ?, ?, ?)`,
        [
            event.title,
            event.description || null,
            event.event_date,
            event.event_type || "other"
        ]
    );

    return result;
};

const updateCalendarEvent = async (id, event) => {
    const [result] = await db.execute(
        `UPDATE literary_calendar
         SET title = ?, description = ?, event_date = ?, event_type = ?
         WHERE id = ?`,
        [
            event.title,
            event.description || null,
            event.event_date,
            event.event_type || "other",
            id
        ]
    );

    return result;
};

const deleteCalendarEvent = async (id) => {
    const [result] = await db.execute(
        "DELETE FROM literary_calendar WHERE id = ?",
        [id]
    );

    return result;
};


// ==========================================
// CONTACT MESSAGES
// ==========================================

const createContactMessage = async (message) => {
    const [result] = await db.execute(
        `INSERT INTO contact_messages
         (user_id, name, email, subject, message)
         VALUES (?, ?, ?, ?, ?)`,
        [
            message.user_id || null,
            message.name,
            message.email,
            message.subject,
            message.message
        ]
    );

    return result;
};

const getAllContactMessages = async (status = null) => {
    let query = `
        SELECT *
        FROM contact_messages
    `;
    const params = [];

    if (status) {
        query += " WHERE status = ?";
        params.push(status);
    }

    query += " ORDER BY created_at DESC";

    const [rows] = await db.execute(query, params);
    return rows;
};

const getContactMessageById = async (id) => {
    const [rows] = await db.execute(
        "SELECT * FROM contact_messages WHERE id = ?",
        [id]
    );

    return rows[0] || null;
};

const updateContactMessageStatus = async (id, status) => {
    const [result] = await db.execute(
        `UPDATE contact_messages
         SET status = ?
         WHERE id = ?`,
        [status, id]
    );

    return result;
};


// ==========================================
// EXPORTS
// ==========================================

module.exports = {
    // Daily thoughts
    getAllDailyThoughts,
    getDailyThoughtById,
    createDailyThought,
    updateDailyThought,
    deactivateDailyThought,

    // Favourites
    getUserFavourites,
    checkFavouriteTarget,
    addFavourite,
    removeFavourite,

    // Literary calendar
    getAllCalendarEvents,
    getCalendarEventById,
    createCalendarEvent,
    updateCalendarEvent,
    deleteCalendarEvent,

    // Contact messages
    createContactMessage,
    getAllContactMessages,
    getContactMessageById,
    updateContactMessageStatus
};
