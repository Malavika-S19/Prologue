# Prologue - AI Story Database

## Module Overview

Module 3 introduces database support for AI-generated
stories, interactive chapters, alternative endings,
personal reading libraries, publishing, moderation,
collaboration and AI generation credit management.

## Database Architecture

Development database: prologue_db
Test database: prologue_test_db
Database engine: MySQL 8.0
Storage engine: InnoDB
Character set: utf8mb4
Collation: utf8mb4_unicode_ci

Original tables: 13
New tables: 21
Total tables: 34

Both database schema definitions match, excluding
current auto-increment counter values.

## Migration Order

Apply the existing common database migrations first:

1. database/prologue_db.sql
2. database/auth_sessions.sql
3. database/profile_settings.sql
4. database/session_settings.sql
5. database/account_verification.sql
6. database/account_deletion.sql
7. database/audit_privacy.sql
8. database/media_cleanup.sql

Then apply the AI story migrations:

9. database/ai_stories.sql
10. database/story_library.sql
11. database/story_publishing.sql
12. database/ai_usage.sql

For an existing database, apply only missing migrations.
Do not blindly rerun previously applied migrations.

Test migrations must target prologue_test_db instead
of prologue_db.

Never delete or reset an existing shared database
without team approval.

## AI Story Core Tables

Migration: database/ai_stories.sql

- ai_stories
- story_settings
- story_chapters
- story_choices

Supports normal and interactive stories, private drafts,
customization, branching chapters and alternative endings.

## Story Library Tables

Migration: database/story_library.sql

- story_reading_progress
- story_reading_history
- story_bookmarks
- story_collections
- story_collection_items
- story_reviews

Supports reading progress, history, bookmarks,
personal collections and story ratings.

Ratings range from 1 to 5.
Hidden reviews must be excluded from public averages.

## Publishing and Moderation Tables

Migration: database/story_publishing.sql

- story_publications
- story_publication_details
- story_publication_chapters
- story_publication_choices
- story_contributions
- story_moderation_logs
- story_reports
- story_branch_origins

Publishing uses versioned story snapshots.

The previously approved version remains public while
a new version is awaiting approval.

Moderators recommend actions.
Administrators perform final moderation decisions.

Independent branches retain source attribution.
Collaborative contributions require creator acceptance
and publication approval.

These permissions and publication workflows must be
enforced by the backend.

## AI Usage Tables

Migration: database/ai_usage.sql

- ai_daily_usage
- ai_generation_requests
- ai_provider_attempts

Daily credit limit: 10 credits per user.
Free and premium members have equal AI credit limits.
Daily reset: Midnight IST.

Credit costs:

- Normal short story: 1
- Normal medium story: 2
- Normal long story: 3
- Interactive story start: 1
- Continue chapter: 1
- Generate branch: 1
- Generate ending: 1
- Reading, saving, reviewing and publishing: 0

Failed generation must release reserved credits.

Primary AI provider: Gemini.
Backup AI provider: Groq.

Provider integration, model availability and actual
free-tier limits are pending verification.

Paid AI usage requires explicit approval.

## Database Integrity

Current schema contains:

- 34 primary keys
- 32 unique constraints
- 58 foreign keys
- 44 CHECK constraints

Total constraints: 168

Database constraints protect relationships, valid
credit balances, duplicate records, chapter references
and selected publication states.

Backend validation is still required for permissions,
state transitions, tree cycles, chapter depth,
publication immutability and credit settlement.

## Testing Results

- Standard backend regression: 225 passed
- Media cleanup: 15 passed
- Deletion OTP security: 5 passed
- Expanded schema deletion protection: 5 passed

Total currently verified backend tests: 250 passed.

Additional database testing:

- Story library: 20 planned test groups passed
- Publishing and moderation: 40 test groups passed
- AI credit management: 32 test groups passed
- Cross-module integration: 12 test groups passed

Development and test schema comparison passed.

Temporary test fixtures were cleaned up.

npm audit reported zero vulnerabilities at test time.

## Running Regression Tests

Run from the backend directory using PowerShell:

    $testFiles = @(
        Get-ChildItem .\tests -Recurse -File -Filter "*.test.js" |
        ForEach-Object { $_.FullName }
    )

    node --test --test-concurrency=1 @testFiles

    node --env-file=.env.test --test --test-concurrency=1 .\tests\mediaCleanup.isolated.js .\tests\deletionOtpSecurity.isolated.js .\tests\expandedSchemaDeletion.isolated.js

The original 14 permanent deletion tests are retained
but deferred because they target the original schema.

The expanded schema protection test currently expects
34 tables and must be reviewed after future migrations.

## Account Deletion Safety

The existing permanent deletion model intentionally
rejects unreviewed database schemas.

The original 13-table safety guard remains unchanged.

Keep the following settings disabled:

ENABLE_ACCOUNT_CLEANUP=false
ENABLE_PERMANENT_DELETION=false
ENABLE_MEDIA_CLEANUP=false

Permanent account deletion requires further privacy
and dependency review before activation.

## Pending Development

- Shared genre and mood taxonomy integration
- Gemini and Groq provider integration
- AI generation APIs
- Interactive chapter and branch APIs
- Reading library APIs
- Publishing and moderation APIs
- Recommendation algorithms
- Version-aware reading progress
- Atomic credit reservation and settlement
- Idempotency and expired reservation recovery
- Global provider usage limits
- Backend authorization and safety validation
- Expanded account deletion implementation

The database foundation is implemented and tested.
AI story backend APIs are not yet implemented.
