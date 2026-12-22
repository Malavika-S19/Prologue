# Prologue Notification API

## Base URL

/api/notifications

## Database migration

database/notifications.sql

Apply the migration after the common user schema.

Membership reminders also require the membership schema.

## Authentication

All notification endpoints require an authenticated account.

The existing HttpOnly authentication cookie is used.
Write requests require the configured frontend Origin.

## Endpoints

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | /api/notifications | List personal notifications |
| GET | /api/notifications/unread-count | Get unread count |
| PATCH | /api/notifications/:id/read | Mark one notification as read |
| PATCH | /api/notifications/read-all | Mark all personal notifications as read |

## List filters

- page: positive integer from 1 to 9999
- status: all, read or unread
- Default page: 1
- Default status: all
- Page size: 20

Example:

GET /api/notifications?page=1&status=unread

## Supported notification types

- membership_renewal
- membership_expiry
- event_reminder
- event_registration
- event_announcement

## Membership reminders

Renewal reminders are generated within seven days of expiry.

Expiry notifications are generated when the membership expires.

Pending and suspended memberships are excluded.
Inactive and unverified accounts are excluded.

Notifications are deduplicated by recipient, membership,
notification type and expiry date.

The reminder service does not charge users or change
membership status or expiry dates.

## Automatic scheduler

Environment setting:

ENABLE_MEMBERSHIP_REMINDERS=false

The scheduler checks memberships hourly when enabled.
It prevents overlapping jobs within the same process.
It stops during graceful server shutdown.
It is disabled in the test environment.

Keep disabled until deployment verification is completed.

## Security

- Authentication required
- Recipient ownership enforcement
- Verified active account checks
- Input validation
- Parameterized SQL queries
- CSRF protection
- Rate limiting
- Duplicate notification prevention
- No public notification creation endpoint
- No-store response caching policy

## Testing

Validator tests:

node --test tests/notificationValidator.test.js

Isolated database and HTTP tests:

node --env-file=.env.test --test --test-concurrency=1 tests/notification.isolated.js

Full regression:

npm test

## Pending integration

Event registration, event announcements and calendar reminders
will be connected after the teammate's event schema is integrated.

Automatic timed scheduler execution requires deployment testing.

Notifications are currently delivered through the in-app API.
