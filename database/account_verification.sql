USE prologue_db;

CREATE TABLE IF NOT EXISTS email_change_requests (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT UNSIGNED NOT NULL,

    old_email VARCHAR(254) NOT NULL,
    new_email VARCHAR(254) NOT NULL,

    otp_hash CHAR(64) NOT NULL,
    expires_at DATETIME NOT NULL,

    attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,

    verified_at DATETIME DEFAULT NULL,
    invalidated_at DATETIME DEFAULT NULL,

    created_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    INDEX idx_email_change_user (
        user_id, created_at
    ),

    INDEX idx_email_change_expiry (
        expires_at
    ),

    CONSTRAINT fk_email_change_user
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE CASCADE
        ON UPDATE RESTRICT
);

CREATE TABLE IF NOT EXISTS account_reactivation_requests (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT UNSIGNED NOT NULL,

    otp_hash CHAR(64) NOT NULL,
    expires_at DATETIME NOT NULL,

    attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,

    verified_at DATETIME DEFAULT NULL,
    invalidated_at DATETIME DEFAULT NULL,

    created_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    INDEX idx_reactivation_user (
        user_id, created_at
    ),

    INDEX idx_reactivation_expiry (
        expires_at
    ),

    CONSTRAINT fk_reactivation_user
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE CASCADE
        ON UPDATE RESTRICT
);
