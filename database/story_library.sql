-- PROLOGUE - AI Stories Module
-- Batch 3B.4: Story library and reading activity
-- Requires prologue_db.sql and ai_stories.sql

USE prologue_db;


-- =========================================
-- 1. STORY READING PROGRESS
-- =========================================

CREATE TABLE IF NOT EXISTS story_reading_progress (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,

    user_id BIGINT UNSIGNED NOT NULL,

    story_id BIGINT UNSIGNED NOT NULL,

    chapter_id BIGINT UNSIGNED NOT NULL,

    reading_position DECIMAL(5,2)
        NOT NULL DEFAULT 0.00,

    is_completed BOOLEAN
        NOT NULL DEFAULT FALSE,

    completed_at DATETIME NULL,

    last_read_at DATETIME(6) NOT NULL
        DEFAULT CURRENT_TIMESTAMP(6),

    created_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    updated_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    PRIMARY KEY (id),

    UNIQUE KEY uq_story_progress_chapter (
        user_id, story_id, chapter_id
    ),

    KEY idx_story_progress_recent (
        user_id, last_read_at
    ),

    KEY idx_story_progress_resume (
        user_id, story_id, last_read_at
    ),

    CONSTRAINT fk_story_progress_user
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE CASCADE
        ON UPDATE RESTRICT,

    CONSTRAINT fk_story_progress_chapter
        FOREIGN KEY (story_id, chapter_id)
        REFERENCES story_chapters(story_id, id)
        ON DELETE RESTRICT
        ON UPDATE RESTRICT,

    CONSTRAINT chk_story_reading_position
        CHECK (
            reading_position BETWEEN 0 AND 100
        ),

    CONSTRAINT chk_story_progress_completed
        CHECK (
            (
                is_completed = 0
                AND completed_at IS NULL
            )
            OR
            (
                is_completed = 1
                AND completed_at IS NOT NULL
                AND reading_position = 100
            )
        )

) ENGINE=InnoDB
DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_unicode_ci;


-- =========================================
-- 2. STORY READING HISTORY
-- =========================================

CREATE TABLE IF NOT EXISTS story_reading_history (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,

    user_id BIGINT UNSIGNED NOT NULL,

    story_id BIGINT UNSIGNED NOT NULL,

    chapter_id BIGINT UNSIGNED NOT NULL,

    started_at DATETIME NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    ended_at DATETIME NULL,

    start_position DECIMAL(5,2)
        NOT NULL DEFAULT 0.00,

    end_position DECIMAL(5,2) NULL,

    created_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (id),

    KEY idx_story_history_user (
        user_id, started_at
    ),

    KEY idx_story_history_story (
        user_id, story_id, started_at
    ),

    KEY idx_story_history_chapter (
        story_id, chapter_id
    ),

    CONSTRAINT fk_story_history_user
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE CASCADE
        ON UPDATE RESTRICT,

    CONSTRAINT fk_story_history_chapter
        FOREIGN KEY (story_id, chapter_id)
        REFERENCES story_chapters(story_id, id)
        ON DELETE RESTRICT
        ON UPDATE RESTRICT,

    CONSTRAINT chk_story_history_start
        CHECK (
            start_position BETWEEN 0 AND 100
        ),

    CONSTRAINT chk_story_history_end
        CHECK (
            end_position IS NULL
            OR end_position BETWEEN 0 AND 100
        ),

    CONSTRAINT chk_story_history_session
        CHECK (
            (
                ended_at IS NULL
                AND end_position IS NULL
            )
            OR
            (
                ended_at IS NOT NULL
                AND end_position IS NOT NULL
                AND ended_at >= started_at
            )
        )

) ENGINE=InnoDB
DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_unicode_ci;


-- =========================================
-- 3. STORY BOOKMARKS
-- =========================================

CREATE TABLE IF NOT EXISTS story_bookmarks (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,

    user_id BIGINT UNSIGNED NOT NULL,

    story_id BIGINT UNSIGNED NOT NULL,

    created_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (id),

    UNIQUE KEY uq_story_bookmark (
        user_id, story_id
    ),

    KEY idx_story_bookmarks_recent (
        user_id, created_at
    ),

    KEY idx_story_bookmarks_story (
        story_id
    ),

    CONSTRAINT fk_story_bookmark_user
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE CASCADE
        ON UPDATE RESTRICT,

    CONSTRAINT fk_story_bookmark_story
        FOREIGN KEY (story_id)
        REFERENCES ai_stories(id)
        ON DELETE CASCADE
        ON UPDATE RESTRICT

) ENGINE=InnoDB
DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_unicode_ci;


-- =========================================
-- 4. STORY COLLECTIONS
-- =========================================

CREATE TABLE IF NOT EXISTS story_collections (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,

    user_id BIGINT UNSIGNED NOT NULL,

    name VARCHAR(100) NOT NULL,

    description VARCHAR(500) NULL,

    created_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    updated_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    PRIMARY KEY (id),

    UNIQUE KEY uq_story_collection_name (
        user_id, name
    ),

    KEY idx_story_collections_recent (
        user_id, updated_at
    ),

    CONSTRAINT fk_story_collection_user
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE CASCADE
        ON UPDATE RESTRICT,

    CONSTRAINT chk_story_collection_name
        CHECK (
            CHAR_LENGTH(TRIM(name)) > 0
        )

) ENGINE=InnoDB
DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_unicode_ci;


-- =========================================
-- 5. STORY COLLECTION ITEMS
-- =========================================

CREATE TABLE IF NOT EXISTS story_collection_items (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,

    collection_id BIGINT UNSIGNED NOT NULL,

    story_id BIGINT UNSIGNED NOT NULL,

    added_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (id),

    UNIQUE KEY uq_story_collection_item (
        collection_id, story_id
    ),

    KEY idx_story_collection_items_recent (
        collection_id, added_at
    ),

    KEY idx_story_collection_items_story (
        story_id
    ),

    CONSTRAINT fk_story_collection_item_collection
        FOREIGN KEY (collection_id)
        REFERENCES story_collections(id)
        ON DELETE CASCADE
        ON UPDATE RESTRICT,

    CONSTRAINT fk_story_collection_item_story
        FOREIGN KEY (story_id)
        REFERENCES ai_stories(id)
        ON DELETE CASCADE
        ON UPDATE RESTRICT

) ENGINE=InnoDB
DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_unicode_ci;


-- =========================================
-- 6. STORY REVIEWS
-- =========================================

CREATE TABLE IF NOT EXISTS story_reviews (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,

    user_id BIGINT UNSIGNED NOT NULL,

    story_id BIGINT UNSIGNED NOT NULL,

    rating TINYINT UNSIGNED NOT NULL,

    review_text VARCHAR(3000) NULL,

    contains_spoilers BOOLEAN
        NOT NULL DEFAULT FALSE,

    status ENUM(
        'active',
        'hidden'
    ) NOT NULL DEFAULT 'active',

    created_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    updated_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    PRIMARY KEY (id),

    UNIQUE KEY uq_story_review_user (
        user_id, story_id
    ),

    KEY idx_story_reviews_recent (
        story_id, status, created_at
    ),

    KEY idx_story_reviews_rating (
        story_id, status, rating
    ),

    KEY idx_story_reviews_user (
        user_id, updated_at
    ),

    CONSTRAINT fk_story_review_user
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE CASCADE
        ON UPDATE RESTRICT,

    CONSTRAINT fk_story_review_story
        FOREIGN KEY (story_id)
        REFERENCES ai_stories(id)
        ON DELETE CASCADE
        ON UPDATE RESTRICT,

    CONSTRAINT chk_story_review_rating
        CHECK (
            rating BETWEEN 1 AND 5
        ),

    CONSTRAINT chk_story_review_spoiler
        CHECK (
            contains_spoilers IN (0, 1)
        ),

    CONSTRAINT chk_story_review_text
        CHECK (
            review_text IS NULL
            OR CHAR_LENGTH(TRIM(review_text)) > 0
        )

) ENGINE=InnoDB
DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_unicode_ci;
