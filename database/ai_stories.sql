-- PROLOGUE - AI Stories Module
-- Batch 3B.3: Core story database
-- Requires prologue_db.sql
-- Shared taxonomy integration deferred

USE prologue_db;

-- =========================================
-- 1. AI STORIES
-- =========================================

CREATE TABLE IF NOT EXISTS ai_stories (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    user_id BIGINT UNSIGNED NOT NULL,

    source_story_id BIGINT UNSIGNED NULL,

    title VARCHAR(200) NOT NULL,
    description TEXT NULL,

    story_type ENUM(
        'normal',
        'interactive'
    ) NOT NULL,

    language VARCHAR(20) NOT NULL DEFAULT 'en',

    story_length ENUM(
        'short',
        'medium',
        'long'
    ) NOT NULL DEFAULT 'medium',

    visibility ENUM(
        'private',
        'public'
    ) NOT NULL DEFAULT 'private',

    status ENUM(
        'active',
        'archived',
        'deleted'
    ) NOT NULL DEFAULT 'active',

    created_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    updated_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    PRIMARY KEY (id),

    KEY idx_ai_stories_user (
        user_id, status, updated_at
    ),

    KEY idx_ai_stories_visibility (
        visibility, status, created_at
    ),

    KEY idx_ai_stories_source (
        source_story_id
    ),

    CONSTRAINT fk_ai_stories_user
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE RESTRICT
        ON UPDATE RESTRICT,

    CONSTRAINT fk_ai_stories_source
        FOREIGN KEY (source_story_id)
        REFERENCES ai_stories(id)
        ON DELETE SET NULL
        ON UPDATE RESTRICT

) ENGINE=InnoDB
DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_unicode_ci;


-- =========================================
-- 2. STORY SETTINGS
-- =========================================

CREATE TABLE IF NOT EXISTS story_settings (
    story_id BIGINT UNSIGNED NOT NULL,

    customization_mode ENUM(
        'quick',
        'advanced'
    ) NOT NULL DEFAULT 'quick',

    custom_prompt TEXT NULL,

    setting_description TEXT NULL,

    character_details JSON NULL,

    writing_style VARCHAR(100) NULL,

    narrative_perspective ENUM(
        'first_person',
        'second_person',
        'third_person',
        'automatic'
    ) NOT NULL DEFAULT 'automatic',

    max_chapters SMALLINT UNSIGNED
        NOT NULL DEFAULT 6,

    allow_reader_branching BOOLEAN
        NOT NULL DEFAULT FALSE,

    allow_contributions BOOLEAN
        NOT NULL DEFAULT FALSE,

    created_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    updated_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    PRIMARY KEY (story_id),

    CONSTRAINT fk_story_settings_story
        FOREIGN KEY (story_id)
        REFERENCES ai_stories(id)
        ON DELETE CASCADE
        ON UPDATE RESTRICT,

    CONSTRAINT chk_story_max_chapters
        CHECK (max_chapters BETWEEN 1 AND 50)

) ENGINE=InnoDB
DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_unicode_ci;


-- =========================================
-- 3. STORY CHAPTERS
-- =========================================

CREATE TABLE IF NOT EXISTS story_chapters (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,

    story_id BIGINT UNSIGNED NOT NULL,

    parent_chapter_id BIGINT UNSIGNED NULL,

    chapter_number SMALLINT UNSIGNED NOT NULL,

    title VARCHAR(200) NOT NULL,

    content MEDIUMTEXT NOT NULL,

    context_summary TEXT NULL,

    is_ending BOOLEAN NOT NULL DEFAULT FALSE,

    root_marker TINYINT GENERATED ALWAYS AS (
        CASE
            WHEN parent_chapter_id IS NULL THEN 1
            ELSE NULL
        END
    ) STORED,

    created_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (id),

    UNIQUE KEY uq_story_chapter_identity (
        story_id, id
    ),

    UNIQUE KEY uq_story_single_root (
        story_id, root_marker
    ),

    KEY idx_story_chapters_parent (
        story_id, parent_chapter_id
    ),

    KEY idx_story_chapters_depth (
        story_id, chapter_number
    ),

    CONSTRAINT fk_story_chapters_story
        FOREIGN KEY (story_id)
        REFERENCES ai_stories(id)
        ON DELETE RESTRICT
        ON UPDATE RESTRICT,

    CONSTRAINT fk_story_chapters_parent
        FOREIGN KEY (story_id, parent_chapter_id)
        REFERENCES story_chapters(story_id, id)
        ON DELETE RESTRICT
        ON UPDATE RESTRICT,

    CONSTRAINT chk_story_chapter_depth
        CHECK (
            (
                parent_chapter_id IS NULL
                AND chapter_number = 1
            )
            OR
            (
                parent_chapter_id IS NOT NULL
                AND chapter_number > 1
            )
        )

) ENGINE=InnoDB
DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_unicode_ci;


-- =========================================
-- 4. STORY CHOICES
-- =========================================

CREATE TABLE IF NOT EXISTS story_choices (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,

    story_id BIGINT UNSIGNED NOT NULL,

    chapter_id BIGINT UNSIGNED NOT NULL,

    next_chapter_id BIGINT UNSIGNED NULL,

    choice_type ENUM(
        'ai_generated',
        'custom'
    ) NOT NULL DEFAULT 'ai_generated',

    choice_text VARCHAR(1000) NOT NULL,

    display_order SMALLINT UNSIGNED NULL,

    created_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (id),

    UNIQUE KEY uq_story_choice_order (
        chapter_id, display_order
    ),

    UNIQUE KEY uq_story_choice_result (
        story_id, next_chapter_id
    ),

    KEY idx_story_choices_chapter (
        story_id, chapter_id
    ),

    CONSTRAINT fk_story_choices_chapter
        FOREIGN KEY (story_id, chapter_id)
        REFERENCES story_chapters(story_id, id)
        ON DELETE RESTRICT
        ON UPDATE RESTRICT,

    CONSTRAINT fk_story_choices_next_chapter
        FOREIGN KEY (story_id, next_chapter_id)
        REFERENCES story_chapters(story_id, id)
        ON DELETE RESTRICT
        ON UPDATE RESTRICT,

    CONSTRAINT chk_story_choice_target
        CHECK (
            next_chapter_id IS NULL
            OR next_chapter_id <> chapter_id
        )

) ENGINE=InnoDB
DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_unicode_ci;
