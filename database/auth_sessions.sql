USE prologue_db;

CREATE TABLE IF NOT EXISTS user_sessions (
    id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,

    user_id BIGINT UNSIGNED NOT NULL,

    created_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    expires_at DATETIME NOT NULL,

    revoked_at DATETIME DEFAULT NULL,

    INDEX idx_sessions_user (user_id),

    INDEX idx_sessions_expiry (expires_at),

    CONSTRAINT fk_sessions_user
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE CASCADE
        ON UPDATE RESTRICT
);
