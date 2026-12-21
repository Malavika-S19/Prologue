# Shared Backend Integration

## Installation

Run inside the backend folder:

npm ci

Create a private .env file using .env.example.

Configure your local MySQL application account,
frontend URL and database TLS settings.

Generate separate JWT_SECRET and OTP_SECRET values
using the following command twice:

node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"

Never commit actual credentials.

## Database migration order

For local development, apply the required SQL files
using an authorized MySQL migration account:

1. database/prologue_db.sql
2. database/auth_sessions.sql
3. database/profile_settings.sql
4. database/session_settings.sql
5. database/account_verification.sql
6. database/account_deletion.sql
7. database/books_reading.sql

Review existing schemas before applying migrations.
Do not run migrations against production.

## Shared middleware

const { authenticate } =
    require("../middleware/authMiddleware");

const { allowRoles } =
    require("../middleware/roleMiddleware");

Example protected admin route:

router.post(
    "/",
    authenticate,
    allowRoles("admin"),
    booksController.createBook
);

Authenticated user information:

req.user.id
req.user.role

## API routes

Authentication: /api/auth
Books: /api/books
Health: /api/health

Login uses an HttpOnly session cookie.

Frontend requests must include credentials.
State-changing requests must use the configured
FRONTEND_URL as their Origin.

## Verification

- Authentication integration: 8 checks passed.
- Role middleware: 5 checks passed.
- Mocked Books HTTP routes: 6 checks passed.
- Existing Books files preserved.

## Pending verification

- Actual Books database operations.
- Books model and SQL column compatibility.
- Password recovery and email delivery.
- Admin Books routes remain the Books developer's task.

