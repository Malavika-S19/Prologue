# Prologue - Profile and Account API

## 1. Overview

Module 2: Profile, Preferences and Account Management

- Backend: Node.js and Express
- Database: MySQL (prologue_db)
- Authentication: JWT with HttpOnly cookies
- Image storage: Cloudinary
- Module 2 endpoints: 26
- Combined authentication and Module 2 endpoints: 36

Local API base URL:

    http://127.0.0.1:3000/api

Local frontend URL:

    http://127.0.0.1:5500

## 2. Frontend Integration

Include credentials in authenticated requests.

Example:

    const response = await fetch(
        "http://127.0.0.1:3000/api/profiles/me",
        {
            method: "GET",
            credentials: "include"
        }
    );

    const data = await response.json();

For JSON requests, use Content-Type: application/json.
The frontend origin must match FRONTEND_URL.

Do not store authentication tokens in localStorage.
The browser manages the HttpOnly authentication cookie.

Check response.ok before processing successful responses.
Display the server message when an operation fails.

## 3. Profile Management

### GET /profiles/me

Authentication: Required
Request body: None
Success: 200
Response: profile

### PATCH /profiles/me

Authentication: Required

Allowed JSON fields:

- full_name
- display_name
- bio
- website_url

At least one field is required.
Names must contain 2 to 100 characters.
Biography must not exceed 1000 characters.
Website URL must use HTTP or HTTPS.
Biography and website URL may be null.

Success: 200
Response: message, profile

### PATCH /profiles/me/privacy

Authentication: Required

Allowed boolean fields:

- is_public
- show_reading_activity
- show_writing_activity
- show_interests

At least one field is required.

Success: 200
Response: message, profile

### GET /profiles/:username

Authentication: Not required
Success: 200
Response: profile

Unavailable or private profiles return 404.
Public profiles must not expose private credentials.

## 4. Profile Pictures

### GET /profiles/me/picture

Authentication: Required
Success: 200
Returns current picture information.

### POST /profiles/me/picture

Authentication: Required
Content-Type: multipart/form-data

File field: profile_picture

Requirements:

- One image only
- JPEG, PNG or WebP
- Maximum size: 5 MB
- No additional form fields

Images are processed using Sharp before storage.

Frontend example:

    const form = new FormData();
    form.append("profile_picture", selectedFile);

    const response = await fetch(
        "http://127.0.0.1:3000/api/profiles/me/picture",
        {
            method: "POST",
            credentials: "include",
            body: form
        }
    );

Do not manually set the multipart Content-Type header.

Success: 200
Returns message and updated picture information.

### DELETE /profiles/me/picture

Authentication: Required
Success: 200
Removes the custom picture and restores the default state.

Picture error responses:

- 400: Invalid image or upload request
- 404: Profile unavailable
- 413: Image exceeds 5 MB
- 429: Rate limit exceeded
- 502: Storage upload failed
- 503: Storage unavailable

## 5. Preferences and Onboarding

### GET /preferences/options

Authentication: Not required
Success: 200
Response: interests

Available interests:

- reading
- creative_writing
- ai_stories
- poetry
- literary_competitions
- book_discussions
- literary_events

### GET /preferences/me

Authentication: Required
Success: 200
Returns saved preferences.

### PUT /preferences/me

Authentication: Required

Example JSON:

    {
        "interests": ["reading", "creative_writing"]
    }

Replaces existing interests.
An empty array clears all interests.
Duplicate interests are removed.

Success: 200

### GET /preferences/onboarding

Authentication: Required
Success: 200
Returns onboarding status.

### POST /preferences/onboarding/complete

Authentication: Required

Example JSON:

    {
        "interests": ["reading", "poetry"]
    }

Success: 200
Saves interests and completes onboarding.

### POST /preferences/onboarding/skip

Authentication: Required
Request body: None
Success: 200
Completes onboarding without replacing saved interests.

## 6. Account Management

### PATCH /account/username

Authentication: Required

JSON:

    {
        "username": "new_username"
    }

Username rules:

- 3 to 30 characters
- Letters, numbers and underscores
- Normalized to lowercase
- Unique username
- Change allowed once every 30 days

Success: 200
Response: message, username

### PATCH /account/password

Authentication: Required

Required JSON fields:

- current_password
- new_password
- confirm_password

New password requirements:

- Minimum 8 characters
- Maximum 72 UTF-8 bytes
- Uppercase and lowercase letters
- Number and special character
- Must differ from current password
- Confirmation must match

Success: 200
Response: message, login_required

All existing sessions are revoked.
The user must log in again.

### GET /account/sessions

Authentication: Required
Success: 200
Response: sessions

Returns session information for the current account.

### DELETE /account/sessions/:sessionId

Authentication: Required

Use the session identifier returned by the sessions API.
The identifier must contain 64 lowercase hexadecimal characters.

Success: 200
Response: message, login_required

If the current session is revoked, redirect to login.

### POST /account/deactivate

Authentication: Required

Required JSON field:

- password

Success: 200
Response: message, login_required

Deactivates the account without permanently deleting its data.
Revokes existing sessions.

Administrator and moderator accounts cannot use ordinary
self-deactivation.

Account error responses:

- 400: Invalid request
- 401: Authentication required
- 403: Incorrect password or restricted role
- 404: Account or session unavailable
- 409: Username conflict, cooldown or concurrent change
- 429: Rate limit exceeded

## 7. Email Change

### POST /account/email-change/request

Authentication: Required

Required JSON fields:

- current_password
- new_email

Sends an OTP to the new email address.

Success: 200
Response: message, expires_in, resend_after

### POST /account/email-change/verify

Authentication: Required

Required JSON fields:

- current_password
- otp

OTP must be a six-digit string.

Success: 200
Response:

- message
- email
- notification_sent
- login_required

The old email receives a security notification when delivery
succeeds. Existing sessions are revoked.

The user must log in again using the updated email or username.

## 8. Account Reactivation

### POST /account/reactivation/request

Authentication: Not required

Required JSON fields:

- email
- password

Success: 200
Response: message, expires_in, resend_after

The response is intentionally generic to prevent account
enumeration. A successful response does not guarantee that
an email was sent.

### POST /account/reactivation/verify

Authentication: Not required

Required JSON fields:

- email
- password
- otp

Success: 200
Response: message, login_required

Restores an eligible deactivated account.
The user must log in again.

Ordinary reactivation cannot bypass scheduled account deletion.

## 9. Account Deletion

### POST /account/deletion/request

Authentication: Required

Required JSON field:

- current_password

Success: 200
Response: message, expires_in, resend_after

Sends an account deletion verification OTP.

### POST /account/deletion/verify

Authentication: Required

Required JSON fields:

- current_password
- otp

Success: 200
Response:

- message
- delete_after
- waiting_period_days: 7
- account_status: deactivated

The account is immediately deactivated.
Existing sessions are revoked.
A seven-day cancellation period begins.

Automatic permanent deletion is currently disabled.
The frontend must not claim that permanent deletion has
already occurred.

## 10. Cancel Account Deletion

### POST /account/deletion/cancel/request

Authentication: Not required

Required JSON fields:

- email
- password

Success: 200
Response: message, expires_in, resend_after

Returns a generic response regardless of account eligibility.

### POST /account/deletion/cancel/verify

Authentication: Not required

Required JSON fields:

- email
- password
- otp

Success: 200
Response:

- message
- account_status: active
- login_required: true

Cancellation is permitted only before the deletion deadline.
The account is restored and the user must log in again.

## 11. OTP Security

- Six-digit OTP strings
- Five-minute expiry
- Maximum five incorrect verification attempts
- Resend cooldown: 60 seconds
- HMAC-based OTP storage
- Single-use verification
- Separate verification purposes
- Transaction-based verification

Pending deletion OTPs are invalidated after successful:

- Password change
- Password reset
- Email change
- Account deactivation
- Account reactivation

Email change and deletion requests may return:

- 400: Invalid verification or request
- 403: Incorrect password or restricted operation
- 409: Conflict or unavailable account
- 429: Cooldown or rate limit
- 503: Email delivery unavailable

Never log passwords, OTPs or authentication tokens.

## 12. Database Setup

Use one common database: prologue_db.

For a new database, execute these migration files in order:

1. database/prologue_db.sql
2. database/auth_sessions.sql
3. database/profile_settings.sql
4. database/session_settings.sql
5. database/account_verification.sql
6. database/account_deletion.sql
7. database/audit_privacy.sql
8. database/media_cleanup.sql

For an existing database, apply only missing migrations.
Review the schema and take a backup first.

Do not rerun the audit privacy migration blindly.
Do not drop or recreate an existing team database.

Use a separate restricted application database account.
Administrative database credentials are for migrations only.

## 13. Backend Setup

From the backend directory:

    npm.cmd ci

Configure a local .env using .env.example.
Never commit real credentials.

Start the backend:

    npm.cmd start

Development mode:

    npm.cmd run dev

Cloudinary configuration:

- CLOUDINARY_CLOUD_NAME
- CLOUDINARY_API_KEY
- CLOUDINARY_API_SECRET

Keep these worker flags disabled during development:

    ENABLE_ACCOUNT_CLEANUP=false
    ENABLE_PERMANENT_DELETION=false
    ENABLE_MEDIA_CLEANUP=false

## 14. Automated Testing

Main regression suite:

    npm.cmd test

Isolated database tests:

    node --env-file=.env.test --test tests/permanentDeletion.isolated.js
    node --env-file=.env.test --test tests/mediaCleanup.isolated.js
    node --env-file=.env.test --test tests/deletionOtpSecurity.isolated.js

Isolated tests require:

- Database: prologue_test_db
- Database account: prologue_test_app
- NODE_ENV=test
- EMAIL_MODE=test
- Restricted test database permissions
- All cleanup workers disabled by default

Never point isolated deletion tests at a production database.

Latest verified test results:

| Test group | Passed | Failed |
|---|---:|---:|
| Main regression | 225 | 0 |
| Permanent deletion | 14 | 0 |
| Media cleanup | 15 | 0 |
| OTP invalidation | 5 | 0 |
| Total | 259 | 0 |

## 15. Current Limitations and Deployment Requirements

- Real Cloudinary upload and deletion require integration testing.
- New email change and reactivation email flows require live
  delivery verification.
- Permanent deletion and media cleanup workers are implemented
  and tested but are not connected to the server lifecycle.
- Automatic permanent deletion must remain disabled until all
  team database tables and relationships are reviewed.
- Review media ownership, audit retention and deletion policies.
- Profile privacy does not make existing Cloudinary URLs private.
- Follower approval and blocking belong to future social modules.
- Reading activity, writing activity and interest visibility
  must be enforced by the corresponding future feature APIs.
- Production requires HTTPS, secure configuration and a review
  of CORS, CSRF, cookies, rate limits and database TLS.
- Nested service-returned response fields should be checked
  against service implementations during frontend integration.

## 16. Team Development Rules

- Use the common database and backend connection pool.
- Reuse existing users, roles and profiles.
- Reference users(id) using BIGINT UNSIGNED foreign keys.
- Use existing authentication and authorization middleware.
- Keep API paths under /api.
- Return consistent JSON responses.
- Never commit .env, .env.test, secrets or node_modules.
- Coordinate shared schema changes before applying migrations.
- Test and document new endpoints before integration.

See AUTH_API.md for Module 1 authentication documentation.
