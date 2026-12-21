# PROLOGUE — common module owner development pack

This pack preserves the existing multi-page website and adds common module owner's frontend pages plus a starter Express/MySQL backend.

## 1. Keep your original project safe
Make a backup of the folder before replacing anything. Work from this extracted project folder. Existing original pages, CSS, book data and assets are retained.

## 2. Database setup (MySQL Workbench)

Use one shared database named `prologue_db`.

For a fresh local database, execute these scripts in order:

1. `database/prologue_db.sql`
2. `database/auth_sessions.sql`
3. `database/profile_settings.sql`
4. `database/session_settings.sql`
5. `database/account_verification.sql`
6. `database/account_deletion.sql`
7. `database/audit_privacy.sql`
8. `database/media_cleanup.sql`
9. `database/ai_stories.sql`
10. `database/ai_usage.sql`
11. `database/story_library.sql`
12. `database/story_publishing.sql`
13. `database/story_reading_precision.sql`
14. `database/story_publication_reading.sql`
15. `database/story_discovery_metadata.sql`
16. `database/story_discovery_curation.sql`
17. `database/literary_community.sql`
18. `database/literary_gallery.sql`

Select `prologue_db` before executing migrations that do not specify a database.

For an existing database, back it up first and apply only the outstanding migrations.

The common backend schema through Module 3E.4 contains 36 tables, before additional teammate modules.

All modules must reference the shared `users.id` identity. Do not create duplicate user or role tables.

Keep database credentials and backups private. Never commit them to GitHub.

Permanent account deletion must remain disabled until the expanded schema has completed its privacy and deletion review.


## 3. Backend setup
1. Install Node.js LTS and MySQL Server.
2. Open VS Code terminal at the project folder.
3. Run: `cd backend`
4. Run: `npm install`
5. Copy `.env.example` to `.env`.
6. Edit `.env` and enter your actual MySQL password. Generate a long random JWT_SECRET. Never share or commit `.env`.
7. Run: `npm run dev` (or `npm start`).
8. Open `http://127.0.0.1:3000/api/health`. It should say database connected.

## 4. Run the website
For frontend-only preview, open the project root in VS Code and use Live Server on `index.html`. For API-connected pages, keep the backend running on port 3000 and use Live Server at `http://127.0.0.1:5500`. The API CORS origin in `.env` must match the Live Server address.

## 5. common module owner API endpoints included
- POST `/api/auth/register` — create account; password stored as bcrypt hash
- POST `/api/auth/login` — sign in; HttpOnly cookie
- GET `/api/auth/me` — current user
- POST `/api/auth/logout` — sign out
- PATCH `/api/profiles/me` — update profile
- GET `/api/thoughts/today` — latest daily thought
- GET `/api/thoughts` — thought archive
- POST `/api/thoughts/:id/favorite` — save thought (login required)
- GET `/api/calendar` — upcoming literary dates
- POST `/api/contact` — submit enquiry
- GET `/api/health` — backend/database health check

## 6. API contract to share with teammates
Common user identity is `users.id` (BIGINT UNSIGNED). Krishna and Renjitha should reference this as a foreign key for user-owned records. Do not duplicate users or roles. Ask the team to agree exact route names and request/response shapes before they implement integrations.

Suggested shared conventions: JSON request/response; IDs named `id`; timestamps stored in UTC; route prefix `/api`; errors shaped as `{ "message": "..." }`.

## 7. Important development notes
- Contact email/social links in the original site are placeholders; verify official details before public release.
- Calendar seed dates are examples; verify dates and add author birthdays/anniversaries with reliable sources.
- A real production deployment needs HTTPS, secure cookie settings, CSRF protection strategy, password reset, email verification, admin authorization and validation/rate limits on all sensitive endpoints.
- Daily thought moderation/admin CRUD and privacy-aware public profile viewing should be added before production.
- The sample profile page is member-only; do not expose private profiles through a public API.
