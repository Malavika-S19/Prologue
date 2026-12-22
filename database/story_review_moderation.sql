CREATE TABLE IF NOT EXISTS story_review_moderation_logs (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,

    review_id BIGINT UNSIGNED NOT NULL,

    actor_id BIGINT UNSIGNED NULL,

    action ENUM('hide', 'restore') NOT NULL,

    reason VARCHAR(1000) NOT NULL,

    created_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (id),

    KEY idx_review_moderation_history (
        review_id, created_at
    ),

    CONSTRAINT fk_review_moderation_review
        FOREIGN KEY (review_id)
        REFERENCES story_reviews(id)
        ON DELETE CASCADE,

    CONSTRAINT fk_review_moderation_actor
        FOREIGN KEY (actor_id)
        REFERENCES users(id)
        ON DELETE SET NULL,

    CONSTRAINT chk_review_moderation_reason
        CHECK (CHAR_LENGTH(TRIM(reason)) > 0)

) ENGINE=InnoDB
DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_unicode_ci;
