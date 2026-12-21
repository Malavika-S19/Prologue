USE prologue_db;

CREATE TABLE IF NOT EXISTS account_deletion_requests (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,

    user_id BIGINT UNSIGNED NOT NULL,

    otp_hash CHAR(64) NOT NULL,

    expires_at DATETIME NOT NULL,

    attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,

    verified_at DATETIME DEFAULT NULL,

    invalidated_at DATETIME DEFAULT NULL,

    scheduled_at DATETIME DEFAULT NULL,

    delete_after DATETIME DEFAULT NULL,

    cancelled_at DATETIME DEFAULT NULL,

    created_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    INDEX idx_deletion_user (
        user_id, created_at
    ),

    INDEX idx_deletion_due (
        delete_after, cancelled_at
    ),

    CONSTRAINT fk_deletion_user
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE CASCADE
        ON UPDATE RESTRICT
);

CREATE TABLE IF NOT EXISTS account_deletion_cancellations (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,

    deletion_request_id BIGINT UNSIGNED NOT NULL,

    otp_hash CHAR(64) NOT NULL,

    expires_at DATETIME NOT NULL,

    attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,

    verified_at DATETIME DEFAULT NULL,

    invalidated_at DATETIME DEFAULT NULL,

    created_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    INDEX idx_cancellation_request (
        deletion_request_id, created_at
    ),

    CONSTRAINT fk_cancellation_request
        FOREIGN KEY (deletion_request_id)
        REFERENCES account_deletion_requests(id)
        ON DELETE CASCADE
        ON UPDATE RESTRICT
);
