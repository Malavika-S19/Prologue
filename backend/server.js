const {
    startMembershipReminderScheduler,
    stopMembershipReminderScheduler
} = require("./services/membershipReminderScheduler");

require("dotenv").config({
    path: require("path").resolve(__dirname, ".env"),
    quiet: true
});

const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const cookieParser = require("cookie-parser");

const pool = require("./config/db");
const authRoutes = require("./routes/authRoutes");

const {
    notFound,
    errorHandler
} = require("./middleware/errorMiddleware");

const {
    csrfProtection
} = require("./middleware/csrfMiddleware");

const {
    startCleanup,
    stopCleanup
} = require("./services/accountCleanupService");

const {
    startNewspaperScheduler,
    stopNewspaperScheduler
} = require("./services/newspaperSchedulerService");

const membershipRoutes = require("./routes/membershipRoutes");

const app = express();

const PORT = Number(process.env.PORT || 3000);

app.disable("x-powered-by");

app.use(helmet());

app.use(cors({
    origin: process.env.FRONTEND_URL,
    credentials: true
}));

const { rateLimit } = require("express-rate-limit");

const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 600,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: {
        message: "Too many API requests. Try again later."
    }
});

app.use("/api", apiLimiter);

app.use("/api", (req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
});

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
app.use("/api/profiles/me/picture", require("./routes/profilePictureRoutes"));
app.use("/api/profiles", require("./routes/profileRoutes"));
app.use("/api/account", require("./routes/accountVerificationRoutes"));
app.use("/api/account", require("./routes/accountDeletionRoutes"));
app.use("/api/account", require("./routes/accountRoutes"));
app.use("/api/preferences", require("./routes/preferenceRoutes"));

app.use("/api/ai", require("./routes/aiStoryRoutes"));
app.use("/api/literary", require("./routes/literaryRoutes"));

app.use("/api/gallery", require("./routes/galleryRoutes"));

app.use("/api/newspaper", require("./routes/newspaperRoutes"));

app.use("/api/membership", membershipRoutes);

app.use(
    "/api/notifications",
    require("./routes/notificationRoutes")
);

app.use("/api/admin", require("./routes/adminRoutes"));

app.use("/api/books", require("./routes/booksRoutes"));

app.use(notFound);
app.use(errorHandler);

if (require.main === module) {
    const server = app.listen(PORT, () => {
        console.log(
            `Prologue server running on port ${PORT}`
        );

        startCleanup();
        startNewspaperScheduler();
        startMembershipReminderScheduler();
    });

    let shuttingDown = false;

    const shutdown = () => {
        if (shuttingDown) return;

        shuttingDown = true;

        stopCleanup();

        server.close(async () => {
            try {
                await stopNewspaperScheduler();
        await stopMembershipReminderScheduler();
                await pool.end();
                process.exit(0);
            } catch {
                process.exit(1);
            }
        });
    };

    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
}

module.exports = app;

