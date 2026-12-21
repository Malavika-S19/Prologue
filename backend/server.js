require("dotenv").config({
    path: require("path").resolve(__dirname, ".env"),
    quiet: true
});

const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const cookieParser = require("cookie-parser");

const pool = require("./config/db");
const booksRoutes = require("./routes/booksRoutes");
const authRoutes = require("./routes/authRoutes");

const {
    csrfProtection
} = require("./middleware/csrfMiddleware");

const {
    notFound,
    errorHandler
} = require("./middleware/errorMiddleware");

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.disable("x-powered-by");

app.use(helmet());

app.use(cors({
    origin: process.env.FRONTEND_URL,
    credentials: true
}));

app.use(express.json({
    limit: "100kb"
}));

app.use(cookieParser());

app.use("/api", csrfProtection);

app.get("/", (req, res) => {
    res.json({
        message: "Welcome to Prologue Backend API"
    });
});

app.get("/api/health", async (req, res) => {
    try {
        await pool.query("SELECT 1");

        res.status(200).json({
            status: "success",
            server: "running",
            database: "connected"
        });
    } catch (error) {
        console.error(
            "Database connection failed:",
            error.code
        );

        res.status(503).json({
            status: "error",
            server: "running",
            database: "disconnected"
        });
    }
});

app.use("/api/auth", authRoutes);
app.use("/api/books", booksRoutes);

app.use(notFound);
app.use(errorHandler);

if (require.main === module) {
    app.listen(PORT, () => {
        console.log(
            `Prologue server running on port ${PORT}`
        );
    });
}

module.exports = app;

