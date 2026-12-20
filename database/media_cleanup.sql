USE prologue_db;

CREATE TABLE IF NOT EXISTS media_cleanup_queue (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,

    public_id VARCHAR(255) COLLATE utf8mb4_bin NOT NULL,

    resource_type ENUM('image') NOT NULL DEFAULT 'image',

    status ENUM(
        'pending',
        'processing',
        'completed',
        'failed'
    ) NOT NULL DEFAULT 'pending',

    attempts INT UNSIGNED NOT NULL DEFAULT 0,

    next_attempt_at DATETIME NOT NULL,

    locked_at DATETIME DEFAULT NULL,

    lock_token CHAR(64) DEFAULT NULL,

    completed_at DATETIME DEFAULT NULL,

    last_error VARCHAR(255) DEFAULT NULL,

    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    UNIQUE KEY uq_cleanup_asset (resource_type, public_id),

    INDEX idx_cleanup_pending (status, next_attempt_at),

    INDEX idx_cleanup_locked (status, locked_at)

) ENGINE=InnoDB
DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_unicode_ci;
