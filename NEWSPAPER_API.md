# PROLOGUE - Weekly Literary Newspaper API

## Base URL

http://localhost:3000/api/newspaper

## Database

Common database: prologue_db

Migration: database/newspaper.sql

Tables:
- newspaper_issues
- newspaper_articles
- newspaper_submissions

Apply the migration to the selected database before
using the newspaper APIs.

## Authentication

Public reading endpoints do not require login.

Member submission endpoints require authentication.

Official newspaper management requires the admin role.

Authenticated frontend requests must include:

credentials: "include"

Write requests must originate from the configured
FRONTEND_URL.

## Public APIs

| Method | Endpoint | Purpose |
|---|---|---|
| GET | /issues | List published and archived issues |
| GET | /issues/latest | Latest published issue |
| GET | /issues/:id | Issue details and articles |
| GET | /articles/:id | Read an article |
| GET | /issues/:id/media/cover | View cover |
| GET | /issues/:id/media/pdf | View PDF |

Issue listing supports page and status filters.

Public status filters: published, archived.

Draft and scheduled issues are not publicly accessible.

## Member APIs

| Method | Endpoint | Purpose |
|---|---|---|
| POST | /submissions | Submit literary work |
| GET | /submissions/mine | List own submissions |
| GET | /submissions/mine/:id | View own submission |

Submission request example:

{
  "title": "The Silent Library",
  "content": "Original literary contribution",
  "category": "poetry"
}

Submission categories:
- poetry
- short_story
- essay
- creative_writing
- book_review

Submission states:
- pending
- approved
- rejected

Members cannot access other members' private submissions.

## Administrator APIs

### Issue management

| Method | Endpoint |
|---|---|
| GET | /admin/issues |
| POST | /admin/issues |
| GET | /admin/issues/:id |
| PUT | /admin/issues/:id |

Issue request example:

{
  "title": "Prologue Weekly",
  "issueDate": "2027-01-10",
  "editorsNote": "Welcome to this week's edition."
}

Each issue date must be unique.

### Article management

| Method | Endpoint |
|---|---|
| POST | /admin/issues/:id/articles |
| PUT | /admin/articles/:id |
| DELETE | /admin/articles/:id |

Article request example:

{
  "title": "Recommended Reading",
  "content": "Article content",
  "category": "reading_recommendation",
  "authorName": "Editorial Team",
  "displayOrder": 1
}

Article categories:
- book_review
- author_interview
- literary_news
- reading_recommendation
- poetry
- short_story
- essay
- creative_writing
- announcement

### Submission moderation

| Method | Endpoint |
|---|---|
| GET | /admin/submissions |
| GET | /admin/submissions/:id |
| PATCH | /admin/submissions/:id/review |
| POST | /admin/issues/:id/submissions/:submissionId |

Approval example:

{
  "status": "approved"
}

Rejection example:

{
  "status": "rejected",
  "reviewNote": "Outside the current issue theme."
}

Placement example:

{
  "displayOrder": 2
}

Only approved submissions can be included.

A submission cannot appear in multiple issues.

### Publication management

| Method | Endpoint |
|---|---|
| PATCH | /admin/issues/:id/schedule |
| PATCH | /admin/issues/:id/cancel-schedule |
| PATCH | /admin/issues/:id/publish |
| PATCH | /admin/issues/:id/archive |

Schedule request example:

{
  "scheduledAt": "2027-01-10T04:30:00Z"
}

Schedule timestamps must use UTC.

Publication workflow:

draft -> scheduled -> published -> archived

A scheduled issue can return to draft.

A draft issue can also be published immediately.

An issue must contain at least one article before
scheduling or publication.

Only draft issues can be edited.

Published and archived issues remain publicly readable.

## Cover and PDF management

| Method | Endpoint |
|---|---|
| POST | /admin/issues/:id/media/cover |
| POST | /admin/issues/:id/media/pdf |
| GET | /admin/issues/:id/media/cover |
| GET | /admin/issues/:id/media/pdf |
| DELETE | /admin/issues/:id/media/cover |
| DELETE | /admin/issues/:id/media/pdf |

Upload requests use multipart/form-data.

File field name: file

Cover formats: JPEG, PNG, WebP.
Maximum cover size: 5 MiB.

PDF maximum size: 10 MiB.

Cover images are processed into WebP.

Media can only be changed while an issue is in draft.

Cloudinary assets use authenticated storage.

Media endpoints redirect to signed URLs valid for
five minutes.

The frontend should use the backend media endpoint,
not permanently store the temporary signed URL.

PDF responses support inline delivery. Browser PDF
viewers may provide download controls.

Relative media URLs returned by the API must be
resolved against the backend origin.

## Environment configuration

CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=
ENABLE_NEWSPAPER_SCHEDULER=false

Never commit actual credentials.

The scheduler checks for due issues every 60 seconds
when enabled outside the test environment.

## Testing

Run regression tests:

npm.cmd test

Run isolated newspaper integration tests:

node --env-file=.env.test --test --test-concurrency=1 tests/newspaper.isolated.js

Run live Cloudinary storage verification:

node tests/newspaperStorage.live.js

The live test requires valid Cloudinary credentials
and creates and deletes temporary cloud assets.

Verified results:
- 712 regression tests passed.
- 63 isolated integration tests passed.
- 12 live storage checks passed.

## Remaining deployment verification

- Browser-based PDF rendering and downloading.
- End-to-end multipart HTTP upload verification.
- Scheduler timer verification.
- PDF document safety beyond basic signature checks.
- Durable retry handling for failed media deletion.

Failed cloud deletion currently requires manual
reconciliation.

The scheduler remains disabled until deployment
verification is complete.

