USE prologue_db;

DROP PROCEDURE IF EXISTS migrate_session_settings;

DELIMITER $$

CREATE PROCEDURE migrate_session_settings()
BEGIN

    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'user_sessions'
        AND COLUMN_NAME = 'user_agent'
    ) THEN

        ALTER TABLE user_sessions
        ADD COLUMN user_agent VARCHAR(512) NULL;

    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'user_sessions'
        AND COLUMN_NAME = 'last_active_at'
    ) THEN

        ALTER TABLE user_sessions
        ADD COLUMN last_active_at DATETIME NULL;

    END IF;

END$$

DELIMITER ;

CALL migrate_session_settings();

DROP PROCEDURE IF EXISTS migrate_session_settings;
