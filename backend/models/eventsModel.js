
const db = require("../config/db");

const createEvent = async (eventData) => {
  const {
    title,
    description,
    event_type,
    location,
    start_date,
    end_date,
    registration_deadline,
    capacity,
    created_by,
  } = eventData;

  const [result] = await db.execute(
    `INSERT INTO events
    (title, description, event_type, location, start_date, end_date,
     registration_deadline, capacity, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      title,
      description || null,
      event_type || null,
      location || null,
      start_date,
      end_date,
      registration_deadline || null,
      capacity ?? null,
      created_by || null,
    ]
  );

  return result.insertId;
};

const getAllEvents = async () => {
  const [rows] = await db.execute(
    `SELECT * FROM events ORDER BY start_date ASC`
  );

  return rows;
};

const getEventById = async (id) => {
  const [rows] = await db.execute(
    `SELECT * FROM events WHERE id = ?`,
    [id]
  );

  return rows[0];
};

const updateEvent = async (id, eventData) => {
  const {
    title,
    description,
    event_type,
    location,
    start_date,
    end_date,
    registration_deadline,
    capacity,
    status,
  } = eventData;

  const [result] = await db.execute(
    `UPDATE events
     SET title = ?, description = ?, event_type = ?, location = ?,
         start_date = ?, end_date = ?, registration_deadline = ?,
         capacity = ?, status = ?
     WHERE id = ?`,
    [
      title,
      description || null,
      event_type || null,
      location || null,
      start_date,
      end_date,
      registration_deadline || null,
      capacity ?? null,
      status || "upcoming",
      id,
    ]
  );

  return result.affectedRows;
};

const deleteEvent = async (id) => {
  const [result] = await db.execute(
    `DELETE FROM events WHERE id = ?`,
    [id]
  );

  return result.affectedRows;
};

const registerForEvent = async (eventId, userId) => {
  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();

    // Lock the event row while checking registration conditions.
    const [events] = await connection.execute(
      `SELECT id, status, start_date, registration_deadline, capacity
       FROM events
       WHERE id = ?
       FOR UPDATE`,
      [eventId]
    );

    if (events.length === 0) {
      throw new Error("EVENT_NOT_FOUND");
    }

    const event = events[0];
    const now = Date.now();

    if (event.status !== "upcoming") {
      throw new Error("EVENT_NOT_OPEN");
    }

    if (new Date(event.start_date).getTime() <= now) {
      throw new Error("EVENT_ALREADY_STARTED");
    }

    if (
      event.registration_deadline &&
      new Date(event.registration_deadline).getTime() < now
    ) {
      throw new Error("REGISTRATION_CLOSED");
    }

    // Check for an existing registration.
    const [existing] = await connection.execute(
      `SELECT id, registration_status
       FROM event_registrations
       WHERE event_id = ? AND user_id = ?
       FOR UPDATE`,
      [eventId, userId]
    );

    if (existing.length > 0) {
      if (existing[0].registration_status === "registered") {
        throw new Error("ALREADY_REGISTERED");
      }

      // Count active registrations before reactivating.
      const [count] = await connection.execute(
        `SELECT COUNT(*) AS total
         FROM event_registrations
         WHERE event_id = ?
         AND registration_status = 'registered'`,
        [eventId]
      );

      if (event.capacity !== null && count[0].total >= event.capacity) {
        throw new Error("EVENT_FULL");
      }

      await connection.execute(
        `UPDATE event_registrations
         SET registration_status = 'registered',
             registered_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [existing[0].id]
      );

      await connection.commit();
      return existing[0].id;
    }

    // Check capacity for a new registration.
    const [count] = await connection.execute(
      `SELECT COUNT(*) AS total
       FROM event_registrations
       WHERE event_id = ?
       AND registration_status = 'registered'`,
      [eventId]
    );

    if (event.capacity !== null && count[0].total >= event.capacity) {
      throw new Error("EVENT_FULL");
    }

    const [result] = await connection.execute(
      `INSERT INTO event_registrations (event_id, user_id)
       VALUES (?, ?)`,
      [eventId, userId]
    );

    await connection.commit();
    return result.insertId;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
};

const getEventRegistrations = async (eventId) => {
  const [rows] = await db.execute(
    `SELECT er.*, u.id AS registered_user_id
     FROM event_registrations er
     JOIN users u ON er.user_id = u.id
     WHERE er.event_id = ?
     ORDER BY er.registered_at DESC`,
    [eventId]
  );

  return rows;
};

const cancelEventRegistration = async (eventId, userId) => {
  const [result] = await db.execute(
    `UPDATE event_registrations
     SET registration_status = 'cancelled'
     WHERE event_id = ?
       AND user_id = ?
       AND registration_status = 'registered'`,
    [eventId, userId]
  );

  return result.affectedRows;
};

module.exports = {
  createEvent,
  getAllEvents,
  getEventById,
  updateEvent,
  deleteEvent,
  registerForEvent,
  getEventRegistrations,
  cancelEventRegistration,
};
