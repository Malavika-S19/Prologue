USE prologue_db;

-- =========================================
-- 1. STORY PUBLICATIONS
-- =========================================

CREATE TABLE IF NOT EXISTS story_publications (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    story_id BIGINT UNSIGNED NOT NULL,
    version_number INT UNSIGNED NOT NULL,

    status ENUM(
        'pending_review',
        'published',
        'rejected',
        'superseded',
        'unpublished',
        'hidden',
        'withdrawn'
    ) NOT NULL DEFAULT 'pending_review',

    submitted_by BIGINT UNSIGNED NULL,
    reviewed_by BIGINT UNSIGNED NULL,
    review_reason VARCHAR(1000) NULL,

    submitted_at DATETIME NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    reviewed_at DATETIME NULL,
    published_at DATETIME NULL,

    current_marker TINYINT
        GENERATED ALWAYS AS (
            CASE WHEN status = 'published'
                THEN 1 ELSE NULL END
        ) STORED,

    pending_marker TINYINT
        GENERATED ALWAYS AS (
            CASE WHEN status = 'pending_review'
                THEN 1 ELSE NULL END
        ) STORED,

    created_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    updated_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    PRIMARY KEY (id),

    UNIQUE KEY uq_publication_story_id (
        story_id, id
    ),

    UNIQUE KEY uq_publication_version (
        story_id, version_number
    ),

    UNIQUE KEY uq_publication_current (
        story_id, current_marker
    ),

    UNIQUE KEY uq_publication_pending (
        story_id, pending_marker
    ),

    KEY idx_publication_review_queue (
        status, submitted_at
    ),

    CONSTRAINT fk_publication_story
        FOREIGN KEY (story_id)
        REFERENCES ai_stories(id)
        ON DELETE RESTRICT,

    CONSTRAINT fk_publication_submitter
        FOREIGN KEY (submitted_by)
        REFERENCES users(id)
        ON DELETE SET NULL,

    CONSTRAINT fk_publication_reviewer
        FOREIGN KEY (reviewed_by)
        REFERENCES users(id)
        ON DELETE SET NULL,

    CONSTRAINT chk_publication_version
        CHECK (version_number > 0),

    CONSTRAINT chk_publication_review_dates
        CHECK (
            reviewed_at IS NULL
            OR reviewed_at >= submitted_at
        ),

    CONSTRAINT chk_publication_published
        CHECK (
            status <> 'published'
            OR (
                reviewed_at IS NOT NULL
                AND published_at IS NOT NULL
                AND published_at >= reviewed_at
            )
        )

) ENGINE=InnoDB
DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_unicode_ci;


-- =========================================
-- 2. PUBLICATION DETAILS SNAPSHOT
-- =========================================

CREATE TABLE IF NOT EXISTS story_publication_details (
    publication_id BIGINT UNSIGNED NOT NULL,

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
    ) NOT NULL,

    allow_reader_branching BOOLEAN
        NOT NULL DEFAULT FALSE,

    allow_contributions BOOLEAN
        NOT NULL DEFAULT FALSE,

    created_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (publication_id),

    CONSTRAINT fk_publication_details_version
        FOREIGN KEY (publication_id)
        REFERENCES story_publications(id)
        ON DELETE CASCADE,

    CONSTRAINT chk_publication_details_title
        CHECK (CHAR_LENGTH(TRIM(title)) > 0),

    CONSTRAINT chk_publication_branch_permission
        CHECK (allow_reader_branching IN (0, 1)),

    CONSTRAINT chk_publication_contribution_permission
        CHECK (allow_contributions IN (0, 1))

) ENGINE=InnoDB
DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_unicode_ci;


-- =========================================
-- 3. PUBLICATION CHAPTER SNAPSHOTS
-- =========================================

CREATE TABLE IF NOT EXISTS story_publication_chapters (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,

    publication_id BIGINT UNSIGNED NOT NULL,

    source_chapter_id BIGINT UNSIGNED NOT NULL,

    parent_snapshot_id BIGINT UNSIGNED NULL,

    chapter_number SMALLINT UNSIGNED NOT NULL,

    title VARCHAR(200) NOT NULL,
    content MEDIUMTEXT NOT NULL,

    is_ending BOOLEAN NOT NULL DEFAULT FALSE,

    root_marker TINYINT
        GENERATED ALWAYS AS (
            CASE WHEN parent_snapshot_id IS NULL
                THEN 1 ELSE NULL END
        ) STORED,

    created_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (id),

    UNIQUE KEY uq_publication_chapter_id (
        publication_id, id
    ),

    UNIQUE KEY uq_publication_source_chapter (
        publication_id, source_chapter_id
    ),

    UNIQUE KEY uq_publication_root (
        publication_id, root_marker
    ),

    KEY idx_publication_chapter_parent (
        publication_id, parent_snapshot_id
    ),

    CONSTRAINT fk_publication_chapter_version
        FOREIGN KEY (publication_id)
        REFERENCES story_publications(id)
        ON DELETE RESTRICT,

    CONSTRAINT fk_publication_chapter_parent
        FOREIGN KEY (
            publication_id,
            parent_snapshot_id
        )
        REFERENCES story_publication_chapters(
            publication_id, id
        )
        ON DELETE RESTRICT,

    CONSTRAINT chk_publication_chapter_depth
        CHECK (
            (
                parent_snapshot_id IS NULL
                AND chapter_number = 1
            )
            OR (
                parent_snapshot_id IS NOT NULL
                AND chapter_number > 1
            )
        ),

    CONSTRAINT chk_publication_chapter_ending
        CHECK (is_ending IN (0, 1))

) ENGINE=InnoDB
DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_unicode_ci;


-- =========================================
-- 4. PUBLICATION CHOICE SNAPSHOTS
-- =========================================

CREATE TABLE IF NOT EXISTS story_publication_choices (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,

    publication_id BIGINT UNSIGNED NOT NULL,

    chapter_snapshot_id BIGINT UNSIGNED NOT NULL,

    next_snapshot_id BIGINT UNSIGNED NULL,

    choice_type ENUM(
        'ai_generated',
        'custom'
    ) NOT NULL DEFAULT 'ai_generated',

    choice_text VARCHAR(1000) NOT NULL,

    display_order SMALLINT UNSIGNED NULL,

    created_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (id),

    UNIQUE KEY uq_publication_choice_order (
        chapter_snapshot_id, display_order
    ),

    UNIQUE KEY uq_publication_choice_target (
        publication_id, next_snapshot_id
    ),

    KEY idx_publication_choice_chapter (
        publication_id, chapter_snapshot_id
    ),

    CONSTRAINT fk_publication_choice_chapter
        FOREIGN KEY (
            publication_id,
            chapter_snapshot_id
        )
        REFERENCES story_publication_chapters(
            publication_id, id
        )
        ON DELETE RESTRICT,

    CONSTRAINT fk_publication_choice_target
        FOREIGN KEY (
            publication_id,
            next_snapshot_id
        )
        REFERENCES story_publication_chapters(
            publication_id, id
        )
        ON DELETE RESTRICT,

    CONSTRAINT chk_publication_choice_target
        CHECK (
            next_snapshot_id IS NULL
            OR next_snapshot_id <> chapter_snapshot_id
        ),

    CONSTRAINT chk_publication_choice_text
        CHECK (
            CHAR_LENGTH(TRIM(choice_text)) > 0
        )

) ENGINE=InnoDB
DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_unicode_ci;


-- =========================================
-- 5. COLLABORATIVE CONTRIBUTIONS
-- =========================================

CREATE TABLE IF NOT EXISTS story_contributions (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,

    story_id BIGINT UNSIGNED NOT NULL,
    publication_id BIGINT UNSIGNED NOT NULL,

    contributor_id BIGINT UNSIGNED NULL,

    parent_snapshot_id BIGINT UNSIGNED NOT NULL,

    contribution_type ENUM(
        'continuation',
        'alternative_ending'
    ) NOT NULL,

    title VARCHAR(200) NOT NULL,
    content MEDIUMTEXT NOT NULL,

    status ENUM(
        'pending',
        'accepted',
        'rejected',
        'withdrawn'
    ) NOT NULL DEFAULT 'pending',

    reviewed_by BIGINT UNSIGNED NULL,
    review_reason VARCHAR(1000) NULL,
    reviewed_at DATETIME NULL,

    merged_chapter_id BIGINT UNSIGNED NULL,

    created_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    updated_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    PRIMARY KEY (id),

    UNIQUE KEY uq_contribution_merged_chapter (
        story_id, merged_chapter_id
    ),

    KEY idx_contribution_story_status (
        story_id, status, created_at
    ),

    KEY idx_contribution_user (
        contributor_id, created_at
    ),

    CONSTRAINT fk_contribution_publication
        FOREIGN KEY (story_id, publication_id)
        REFERENCES story_publications(story_id, id)
        ON DELETE RESTRICT,

    CONSTRAINT fk_contribution_parent
        FOREIGN KEY (
            publication_id,
            parent_snapshot_id
        )
        REFERENCES story_publication_chapters(
            publication_id, id
        )
        ON DELETE RESTRICT,

    CONSTRAINT fk_contribution_user
        FOREIGN KEY (contributor_id)
        REFERENCES users(id)
        ON DELETE SET NULL,

    CONSTRAINT fk_contribution_reviewer
        FOREIGN KEY (reviewed_by)
        REFERENCES users(id)
        ON DELETE SET NULL,

    CONSTRAINT fk_contribution_merged_chapter
        FOREIGN KEY (story_id, merged_chapter_id)
        REFERENCES story_chapters(story_id, id)
        ON DELETE RESTRICT,

    CONSTRAINT chk_contribution_title
        CHECK (CHAR_LENGTH(TRIM(title)) > 0),

    CONSTRAINT chk_contribution_content
        CHECK (CHAR_LENGTH(TRIM(content)) > 0),

    CONSTRAINT chk_contribution_accepted
        CHECK (
            (
                status = 'accepted'
                AND merged_chapter_id IS NOT NULL
                AND reviewed_at IS NOT NULL
            )
            OR (
                status <> 'accepted'
                AND merged_chapter_id IS NULL
            )
        )

) ENGINE=InnoDB
DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_unicode_ci;


-- =========================================
-- 6. STORY MODERATION LOGS
-- =========================================

CREATE TABLE IF NOT EXISTS story_moderation_logs (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,

    story_id BIGINT UNSIGNED NOT NULL,
    publication_id BIGINT UNSIGNED NOT NULL,

    actor_id BIGINT UNSIGNED NULL,

    actor_role ENUM(
        'moderator',
        'admin'
    ) NOT NULL,

    action ENUM(
        'recommend_approval',
        'recommend_rejection',
        'recommend_hide',
        'recommend_restore',
        'approve',
        'reject',
        'hide',
        'restore'
    ) NOT NULL,

    reason VARCHAR(1000) NOT NULL,

    created_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (id),

    KEY idx_story_moderation_history (
        story_id, created_at
    ),

    KEY idx_story_moderation_publication (
        publication_id, created_at
    ),

    CONSTRAINT fk_story_moderation_publication
        FOREIGN KEY (story_id, publication_id)
        REFERENCES story_publications(story_id, id)
        ON DELETE RESTRICT,

    CONSTRAINT fk_story_moderation_actor
        FOREIGN KEY (actor_id)
        REFERENCES users(id)
        ON DELETE SET NULL,

    CONSTRAINT chk_story_moderation_action
        CHECK (
            actor_role = 'admin'
            OR action IN (
                'recommend_approval',
                'recommend_rejection',
                'recommend_hide',
                'recommend_restore'
            )
        ),

    CONSTRAINT chk_story_moderation_reason
        CHECK (CHAR_LENGTH(TRIM(reason)) > 0)

) ENGINE=InnoDB
DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_unicode_ci;


-- =========================================
-- 7. STORY REPORTS
-- =========================================

CREATE TABLE IF NOT EXISTS story_reports (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,

    story_id BIGINT UNSIGNED NOT NULL,
    publication_id BIGINT UNSIGNED NOT NULL,

    reporter_id BIGINT UNSIGNED NULL,

    category ENUM(
        'inappropriate_content',
        'harassment',
        'copyright',
        'spam',
        'privacy_violation',
        'other'
    ) NOT NULL,

    description VARCHAR(2000) NULL,

    status ENUM(
        'pending',
        'under_review',
        'resolved',
        'dismissed'
    ) NOT NULL DEFAULT 'pending',

    resolved_by BIGINT UNSIGNED NULL,
    resolution_reason VARCHAR(1000) NULL,
    resolved_at DATETIME NULL,

    open_marker TINYINT
        GENERATED ALWAYS AS (
            CASE WHEN status IN (
                'pending', 'under_review'
            ) THEN 1 ELSE NULL END
        ) STORED,

    created_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    updated_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    PRIMARY KEY (id),

    UNIQUE KEY uq_story_open_report (
        reporter_id, publication_id, open_marker
    ),

    KEY idx_story_report_queue (
        status, created_at
    ),

    CONSTRAINT fk_story_report_publication
        FOREIGN KEY (story_id, publication_id)
        REFERENCES story_publications(story_id, id)
        ON DELETE RESTRICT,

    CONSTRAINT fk_story_report_user
        FOREIGN KEY (reporter_id)
        REFERENCES users(id)
        ON DELETE SET NULL,

    CONSTRAINT fk_story_report_resolver
        FOREIGN KEY (resolved_by)
        REFERENCES users(id)
        ON DELETE SET NULL,

    CONSTRAINT chk_story_report_resolution
        CHECK (
            (
                status IN ('resolved', 'dismissed')
                AND resolved_at IS NOT NULL
                AND resolution_reason IS NOT NULL
                AND CHAR_LENGTH(TRIM(resolution_reason)) > 0
            )
            OR (
                status IN ('pending', 'under_review')
                AND resolved_at IS NULL
            )
        )

) ENGINE=InnoDB
DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_unicode_ci;


-- =========================================
-- 8. INDEPENDENT BRANCH ORIGINS
-- =========================================

CREATE TABLE IF NOT EXISTS story_branch_origins (
    branch_story_id BIGINT UNSIGNED NOT NULL,

    source_story_id BIGINT UNSIGNED NOT NULL,

    source_publication_id BIGINT UNSIGNED NOT NULL,

    source_snapshot_id BIGINT UNSIGNED NOT NULL,

    created_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (branch_story_id),

    KEY idx_branch_origin_source (
        source_story_id
    ),

    CONSTRAINT fk_branch_origin_story
        FOREIGN KEY (branch_story_id)
        REFERENCES ai_stories(id)
        ON DELETE RESTRICT,

    CONSTRAINT fk_branch_origin_publication
        FOREIGN KEY (
            source_story_id,
            source_publication_id
        )
        REFERENCES story_publications(
            story_id, id
        )
        ON DELETE RESTRICT,

    CONSTRAINT fk_branch_origin_snapshot
        FOREIGN KEY (
            source_publication_id,
            source_snapshot_id
        )
        REFERENCES story_publication_chapters(
            publication_id, id
        )
        ON DELETE RESTRICT,

    CONSTRAINT chk_branch_origin_self
        CHECK (branch_story_id <> source_story_id)

) ENGINE=InnoDB
DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_unicode_ci;
