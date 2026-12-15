# PROLOGUE common database ownership

Database: `prologue_db` (one database only).

common module owner owns: `roles`, `users`, `profiles`, `daily_thoughts`, `thought_favorites`, `literary_events`, `contact_messages`.
Krishna owns: books, categories, reading lists, reading progress, reviews, memberships, competitions.
Renjitha owns: stories, story reviews, writer posts, community posts, comments, gallery and newspaper-related tables.

All user-owned tables should reference `users(id)` and must not create a second users table. Use `BIGINT UNSIGNED` for user foreign keys to match `users.id`. Agree exact table names with the team before writing their SQL scripts.
