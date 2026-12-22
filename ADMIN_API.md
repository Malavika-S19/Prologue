# Prologue Administrator API

## Base URL

/api/admin

## Authentication and authorization

All administrator endpoints require:

- Valid authentication cookie
- Active and verified account
- Administrator role
- Database-level administrator authorization
- Valid frontend Origin for write requests

Ordinary users and moderators cannot access these endpoints.

## Database migration

database/user_status_logs.sql

Apply after the common users and roles schema.

Dashboard statistics also require the existing story,
literary community, membership and newspaper schemas.

## Endpoints

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | /api/admin/dashboard | Dashboard statistics |
| GET | /api/admin/users | List registered users |
| GET | /api/admin/users/:id | Account details |
| PATCH | /api/admin/users/:id/status | Suspend or restore account |

## Dashboard statistics

The dashboard provides:

- Registered and verified user counts
- Active, suspended and deactivated account counts
- Normal and interactive AI story counts
- Story publication statistics
- Writer and community post statistics
- Literary gallery statistics
- Comment statistics
- Literary and AI story report statistics
- Membership and renewal statistics
- Membership plan statistics
- Payment transaction statistics
- Newspaper issue and submission statistics

Test and live payment amounts are reported separately.

Payment amounts are returned as strings in minor currency
units (paise). They represent recorded verified payments,
not reconciled revenue.

## User list filters

- page: 1 to 9999
- status: all, active, suspended, deactivated
- role: all, user, moderator, admin
- search: maximum 100 characters
- Page size: 20

Example:

GET /api/admin/users?page=1&status=active&role=user

Search supports name, username and email.

Passwords, authentication tokens and OTP values are not exposed.

## Account status management

PATCH /api/admin/users/:id/status

Suspension request:

{
    "action": "suspend",
    "reason": "Account policy violation"
}

Restoration request:

{
    "action": "restore",
    "reason": "Account review completed"
}

A reason is required and must not exceed 500 characters.

Supported transitions:

- Active to suspended
- Suspended to active

Administrators cannot suspend themselves or other administrators.

Deactivated accounts use the existing account reactivation process.

Account status changes revoke existing sessions.
Restoration does not reactivate revoked sessions.

Account status changes, session revocation and audit logging
are performed within a single database transaction.

Suspension does not delete content, cancel memberships
or issue refunds.

## Existing management APIs

The administrator frontend should reuse the existing
module-specific APIs for:

- AI story moderation
- Literary community moderation
- Content reports
- Featured literary content
- Writing challenges
- Newspaper management
- Membership plans and status management
- Payment and renewal history

Refer to the corresponding module API documentation.

## Security

- Administrator role enforcement
- Database-level authorization
- Parameterized SQL queries
- Input validation
- CSRF protection
- Read and write rate limits
- No-store response caching
- Session revocation
- Account status audit records

## Testing

Validator tests:

node --test tests/adminUserValidator.test.js

Isolated database and HTTP tests:

node --env-file=.env.test --test --test-concurrency=1 tests/admin.isolated.js

Full regression:

npm test

Verified results:

- 46 administrator validator tests passed
- 33 administrator integration tests passed
- 992 full regression tests passed
- Zero reported dependency vulnerabilities
- Temporary test records removed

## Pending integration

Books, reading statistics, competitions, events and other
teammate-dependent administrator functions will be connected
during team backend integration.

Permanent account deletion remains disabled pending
the final database privacy review.

Live payment operations remain disabled.

## Books catalogue statistics

The administrator dashboard includes a books object:

- total: All book records.
- active: Publicly available books.
- inactive: Deactivated books.
- categories: Total book categories.
- genres: Total book genres.
- moods: Total book moods.

Requires the books_reading.sql migration.
