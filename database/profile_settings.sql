-- PROLOGUE: Module 2 - Profile and account settings
-- Apply after prologue_db.sql and auth_sessions.sql.

USE prologue_db;

DROP PROCEDURE IF EXISTS migrate_profile_settings;

DELIMITER $$

CREATE PROCEDURE migrate_profile_settings()
BEGIN

    IF NOT EXISTS (
        SELECT 1 FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'profiles'
        AND COLUMN_NAME = 'show_interests'
    ) THEN
        ALTER TABLE profiles
        ADD COLUMN show_interests BOOLEAN NOT NULL DEFAULT FALSE;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'profiles'
        AND COLUMN_NAME = 'profile_picture_public_id'
    ) THEN
        ALTER TABLE profiles
        ADD COLUMN profile_picture_public_id VARCHAR(255) DEFAULT NULL;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'users'
        AND COLUMN_NAME = 'username_changed_at'
    ) THEN
        ALTER TABLE users
        ADD COLUMN username_changed_at DATETIME DEFAULT NULL;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'users'
        AND COLUMN_NAME = 'deactivated_at'
    ) THEN
        ALTER TABLE users
        ADD COLUMN deactivated_at DATETIME DEFAULT NULL;
    END IF;

END$$

DELIMITER ;

CALL migrate_profile_settings();

DROP PROCEDURE IF EXISTS migrate_profile_settings;
