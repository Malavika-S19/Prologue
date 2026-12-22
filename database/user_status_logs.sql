CREATE TABLE IF NOT EXISTS user_status_logs (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,

    user_id BIGINT UNSIGNED NULL,

    admin_user_id BIGINT UNSIGNED NULL,

    previous_status ENUM(
        'active',
        'suspended'
    ) NOT NULL,

    new_status ENUM(
        'active',
        'suspended'
    ) NOT NULL,

    action ENUM(
        'suspend',
        'restore'
    ) NOT NULL,

    reason VARCHAR(500) NOT NULL,

    created_at DATETIME NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_user_status_target
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE SET NULL,

    CONSTRAINT fk_user_status_admin
        FOREIGN KEY (admin_user_id)
        REFERENCES users(id)
        ON DELETE SET NULL,

    CONSTRAINT chk_user_status_transition
        CHECK (
            (
                action = 'suspend'
                AND previous_status = 'active'
                AND new_status = 'suspended'
            )
            OR
            (
                action = 'restore'
                AND previous_status = 'suspended'
                AND new_status = 'active'
            )
        ),

    CONSTRAINT chk_user_status_reason
        CHECK (CHAR_LENGTH(TRIM(reason)) > 0),

    INDEX idx_user_status_target (
        user_id,
        created_at
    ),

    INDEX idx_user_status_admin (
        admin_user_id,
        created_at
    )

) ENGINE=InnoDB
DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_unicode_ci;
