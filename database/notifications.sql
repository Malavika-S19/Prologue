CREATE TABLE IF NOT EXISTS notifications (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,

    user_id BIGINT UNSIGNED NOT NULL,

    type ENUM(
        'membership_renewal',
        'membership_expiry',
        'event_reminder',
        'event_registration',
        'event_announcement'
    ) NOT NULL,

    title VARCHAR(150) NOT NULL,

    message VARCHAR(1000) NOT NULL,

    reference_id BIGINT UNSIGNED NULL,

    deduplication_key VARCHAR(191)
        CHARACTER SET ascii
        COLLATE ascii_bin NOT NULL,

    read_at DATETIME NULL,

    created_at DATETIME NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_notifications_user
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE CASCADE,

    CONSTRAINT uq_notification_deduplication
        UNIQUE (user_id, deduplication_key),

    CONSTRAINT chk_notification_title
        CHECK (CHAR_LENGTH(TRIM(title)) > 0),

    CONSTRAINT chk_notification_message
        CHECK (CHAR_LENGTH(TRIM(message)) > 0),

    CONSTRAINT chk_notification_key
        CHECK (CHAR_LENGTH(TRIM(deduplication_key)) > 0),

    CONSTRAINT chk_notification_read_date
        CHECK (
            read_at IS NULL
            OR read_at >= created_at
        ),

    INDEX idx_notifications_user_created (
        user_id,
        created_at,
        id
    ),

    INDEX idx_notifications_user_unread (
        user_id,
        read_at,
        created_at,
        id
    )

) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;
