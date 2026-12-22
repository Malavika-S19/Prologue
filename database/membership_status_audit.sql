CREATE TABLE IF NOT EXISTS membership_status_logs (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,

    membership_id BIGINT UNSIGNED NOT NULL,
    admin_user_id BIGINT UNSIGNED NULL,

    previous_status ENUM(
        'pending',
        'active',
        'expired',
        'suspended'
    ) NOT NULL,

    new_status ENUM(
        'pending',
        'active',
        'expired',
        'suspended'
    ) NOT NULL,

    action ENUM(
        'suspend',
        'restore'
    ) NOT NULL,

    created_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_membership_log_member
        FOREIGN KEY (membership_id)
        REFERENCES memberships(id)
        ON DELETE RESTRICT,

    CONSTRAINT fk_membership_log_admin
        FOREIGN KEY (admin_user_id)
        REFERENCES users(id)
        ON DELETE SET NULL,

    CONSTRAINT chk_membership_log_change
        CHECK (previous_status <> new_status),

    INDEX idx_membership_log_history (
        membership_id,
        created_at
    ),

    INDEX idx_membership_log_admin (
        admin_user_id,
        created_at
    )

) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;
