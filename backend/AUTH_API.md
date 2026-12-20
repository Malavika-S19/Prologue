# Prologue Authentication API

## Base URL

http://127.0.0.1:3000/api/auth

Frontend development URL:

http://127.0.0.1:5500

All request bodies use JSON.

Frontend requests must include credentials: "include".

## Authentication Endpoints

| Method | Endpoint | Request fields | Authentication |
|--------|----------|----------------|----------------|
| POST | /register | full_name, username, email, password, confirm_password | No |
| POST | /verify-email | email, otp | No |
| POST | /resend-otp | email | No |
| POST | /login | identifier, password | No |
| POST | /forgot-password | email | No |
| POST | /verify-reset-otp | email, otp | No |
| POST | /reset-password | reset_token, password, confirm_password | No |
| GET | /me | None | Yes |
| POST | /logout | None | Yes |
| POST | /logout-all | None | Yes |

## Registration

- Username: 3-30 letters, numbers or underscores.
- Password: minimum 8 characters, maximum 72 UTF-8 bytes.
- Requires uppercase, lowercase, number and special character.
- All registered accounts receive the user role.
- A profile is automatically created.
- Email verification is required before login.

## OTP Verification

- Six-digit OTP submitted as a string.
- Valid for five minutes.
- Maximum five incorrect attempts per OTP.
- Resend cooldown: 60 seconds.
- Previous OTPs are invalidated when a new OTP is issued.
- OTPs are never returned in public API responses.

## Login

Example request:

{
    "identifier": "username_or_email",
    "password": "your_password"
}

Successful login sets an HttpOnly authentication cookie.

The frontend must not store authentication tokens in localStorage.

Example frontend integration:

fetch("http://127.0.0.1:3000/api/auth/me", {
    credentials: "include"
});

## Password Recovery

1. Request a recovery OTP using /forgot-password.
2. Submit email and OTP to /verify-reset-otp.
3. Receive a temporary reset_token.
4. Submit reset_token, password and confirm_password
   to /reset-password.
5. Log in again using the new password.

Reset tokens expire after ten minutes and are single-use.

Password reset revokes existing login sessions.

## Roles

- user
- moderator
- admin

Roles are read from the database during authenticated requests.

Public registration cannot create moderator or admin accounts.

## Backend Middleware Integration

Example protected route:

const { authenticate } =
    require("../middleware/authMiddleware");

router.get("/example", authenticate, controller);

The authenticated user is available through req.user.

Example role-restricted route:

const { allowRoles } =
    require("../middleware/roleMiddleware");

router.post(
    "/example",
    authenticate,
    allowRoles("admin", "moderator"),
    controller
);

## HTTP Status Codes

- 200: Successful request
- 201: Account created
- 400: Invalid request
- 401: Authentication required or invalid credentials
- 403: Forbidden or email verification required
- 409: Duplicate account
- 429: Rate limit exceeded
- 500: Unexpected server error

## Local Setup

1. Install backend dependencies using npm ci.
2. Execute database/prologue_db.sql.
3. Execute database/auth_sessions.sql.
4. Create a local .env using backend/.env.example.
5. Configure local MySQL credentials and TLS certificate.
6. Generate separate JWT_SECRET and OTP_SECRET values.
7. Run npm test.
8. Run npm start.

Never commit .env or private credentials.

## Current Testing Status

64 automated tests passed on the development machine.

## Pending Production Requirements

- Official Gmail SMTP configuration and delivery testing.
- Additional account-level abuse prevention.
- Shared rate-limit storage for multiple server instances.
- Automatic account cleanup testing.
- Permanent session revocation on administrative suspension.
- Production HTTPS, cookie and CORS configuration.
- Additional password recovery security tests.

The authentication module is ready for local integration
but is not yet approved for production deployment.
