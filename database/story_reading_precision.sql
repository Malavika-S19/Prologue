-- PROLOGUE - Story reading timestamp precision
-- Requires story_library.sql
-- Apply to the selected database.

ALTER TABLE story_reading_progress
    MODIFY COLUMN last_read_at DATETIME(6)
        NOT NULL DEFAULT CURRENT_TIMESTAMP(6);
