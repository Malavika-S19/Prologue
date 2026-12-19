
require("dotenv").config({ quiet: true });

const express = require("express");
const cors = require("cors");
const cookieParser = require("cookie-parser");
const pool = require("./config/db");

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors({
    origin: process.env.FRONTEND_URL,
    credentials: true
}));

app.use(express.json());
app.use(cookieParser());

// Home route
app.get("/", (req, res) => {
    res.json({
        message: "Welcome to Prologue Backend API"
    });
});

// Database health check
app.get("/api/health", async (req, res) => {
    try {
        await pool.query("SELECT 1");

        res.status(200).json({
            status: "success",
            server: "running",
            database: "connected"
        });

    } catch (error) {
        console.error("Database connection failed:", error.code);

        res.status(503).json({
            status: "error",
            server: "running",
            database: "disconnected"
        });
    }
});

// Start the server
app.listen(PORT, () => {
    console.log(`Prologue server running on port ${PORT}`);
});
