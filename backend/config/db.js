require("dotenv").config({
    path: require("path").resolve(__dirname, "../.env"),
    quiet: true
});

const mysql = require("mysql2/promise");
const fs = require("node:fs");

const dbConfig = {
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,

    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,

    timezone: "Z",
    supportBigNumbers: true,
    bigNumberStrings: true
};

// Enable secure TLS connection
if (process.env.DB_SSL === "true") {
    if (!process.env.DB_SSL_CA) {
        throw new Error("Database CA certificate path is missing.");
    }

    dbConfig.ssl = {
        ca: fs.readFileSync(process.env.DB_SSL_CA, "utf8"),
        rejectUnauthorized: true,

        // Allow hostname mismatch only for local development
        verifyIdentity: !(
            process.env.NODE_ENV !== "production" &&
            process.env.DB_HOST === "localhost"
        )
    };
}

// Create database connection pool
const pool = mysql.createPool(dbConfig);

// Keep MySQL session timestamps consistent with UTC.
pool.on("connection", (connection) => {
    connection.query(
        "SET SESSION time_zone = '+00:00'",
        (error) => {
            if (error) {
                console.error("Database timezone initialization failed.");
                connection.destroy();
            }
        }
    );
});

module.exports = pool;