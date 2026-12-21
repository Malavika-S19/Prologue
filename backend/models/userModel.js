const pool = require("../config/db");

// 1. Find a user by email
const findUserByEmail = async (email) => {
    const [rows] = await pool.execute(
        "SELECT * FROM users WHERE email = ? LIMIT 1",
        [email]
    );

    return rows[0] || null;
};

// 2. Find a user by username
const findUserByUsername = async (username) => {
    const [rows] = await pool.execute(
        "SELECT * FROM users WHERE username = ? LIMIT 1",
        [username]
    );

    return rows[0] || null;
};

// 3. Find a user by ID
const findUserById = async (id) => {
    const [rows] = await pool.execute(
        `SELECT
            users.id,
            users.full_name,
            users.username,
            users.email,
            users.email_verified_at,
            users.status,
            users.onboarding_completed,
            roles.name AS role
         FROM users
         INNER JOIN roles ON users.role_id = roles.id
         WHERE users.id = ?
         LIMIT 1`,
        [id]
    );

    return rows[0] || null;
};

// 4. Create a new user and default profile
const createUser = async ({
    full_name,
    username,
    email,
    password_hash
}) => {
    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        // Retrieve the default user role
        const [roles] = await connection.execute(
            "SELECT id FROM roles WHERE name = ?",
            ["user"]
        );

        if (roles.length === 0) {
            throw new Error("Default user role not found.");
        }

        const roleId = roles[0].id;

        // Insert the user account
        const [result] = await connection.execute(
            `INSERT INTO users
                (role_id, full_name, username, email, password_hash)
             VALUES (?, ?, ?, ?, ?)`,
            [
                roleId,
                full_name,
                username,
                email,
                password_hash
            ]
        );

        const userId = result.insertId;

        // Create the default user profile
        await connection.execute(
            `INSERT INTO profiles
                (user_id, display_name)
             VALUES (?, ?)`,
            [userId, full_name]
        );

        // Save both database operations
        await connection.commit();

        return {
            id: userId,
            full_name,
            username,
            email,
            role: "user",
            email_verified: false
        };

    } catch (error) {
        await connection.rollback();
        throw error;

    } finally {
        connection.release();
    }
};

module.exports = {
    findUserByEmail,
    findUserByUsername,
    findUserById,
    createUser
};