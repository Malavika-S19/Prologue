USE prologue_db;

CREATE TABLE IF NOT EXISTS story_publication_reading_progress (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,

    user_id BIGINT UNSIGNED NOT NULL,
    publication_id BIGINT UNSIGNED NOT NULL,
    snapshot_id BIGINT UNSIGNED NOT NULL,

    reading_position DECIMAL(5,2)
        NOT NULL DEFAULT 0,

    is_completed BOOLEAN NOT NULL DEFAULT FALSE,

    completed_at DATETIME NULL,

    last_read_at DATETIME(6) NOT NULL
        DEFAULT CURRENT_TIMESTAMP(6),

    created_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    updated_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    PRIMARY KEY (id),

    UNIQUE KEY uq_public_reading_progress (
        user_id, publication_id, snapshot_id
    ),

    KEY idx_public_reading_recent (
        user_id, last_read_at
    ),

    KEY idx_public_reading_publication (
        user_id, publication_id, last_read_at
    ),

    CONSTRAINT fk_public_progress_user
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE CASCADE,

    CONSTRAINT fk_public_progress_snapshot
        FOREIGN KEY (publication_id, snapshot_id)
        REFERENCES story_publication_chapters(
            publication_id, id
        )
        ON DELETE RESTRICT,

    CONSTRAINT chk_public_progress_position
        CHECK (
            reading_position BETWEEN 0 AND 100
        ),

    CONSTRAINT chk_public_progress_completion
        CHECK (
            (
                is_completed = FALSE
                AND completed_at IS NULL
            )
            OR (
                is_completed = TRUE
                AND completed_at IS NOT NULL
                AND reading_position = 100
            )
        )

) ENGINE=InnoDB
DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_unicode_ci;


CREATE TABLE IF NOT EXISTS story_publication_reading_history (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,

    user_id BIGINT UNSIGNED NOT NULL,
    publication_id BIGINT UNSIGNED NOT NULL,
    snapshot_id BIGINT UNSIGNED NOT NULL,

    started_at DATETIME NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    ended_at DATETIME NULL,

    start_position DECIMAL(5,2)
        NOT NULL DEFAULT 0,

    end_position DECIMAL(5,2) NULL,

    created_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (id),

    KEY idx_public_history_user (
        user_id, started_at
    ),

    KEY idx_public_history_publication (
        user_id, publication_id, started_at
    ),

    KEY idx_public_history_snapshot (
        publication_id, snapshot_id
    ),

    CONSTRAINT fk_public_history_user
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE CASCADE,

    CONSTRAINT fk_public_history_snapshot
        FOREIGN KEY (publication_id, snapshot_id)
        REFERENCES story_publication_chapters(
            publication_id, id
        )
        ON DELETE RESTRICT,

    CONSTRAINT chk_public_history_start
        CHECK (
            start_position BETWEEN 0 AND 100
        ),

    CONSTRAINT chk_public_history_end
        CHECK (
            end_position IS NULL
            OR end_position BETWEEN 0 AND 100
        ),

    CONSTRAINT chk_public_history_session
        CHECK (
            (
                ended_at IS NULL
                AND end_position IS NULL
            )
            OR (
                ended_at IS NOT NULL
                AND end_position IS NOT NULL
                AND ended_at >= started_at
            )
        )

) ENGINE=InnoDB
DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_unicode_ci;
