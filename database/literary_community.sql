USE prologue_db;

CREATE TABLE literary_categories (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    section ENUM('writer','community') NOT NULL,
    name VARCHAR(100) NOT NULL,
    slug VARCHAR(100) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE KEY uq_literary_category (section, slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_unicode_ci;

CREATE TABLE literary_posts (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT UNSIGNED NOT NULL,
    category_id BIGINT UNSIGNED NULL,
    section ENUM('writer','community') NOT NULL,
    title VARCHAR(200) NULL,
    content MEDIUMTEXT NOT NULL,
    status ENUM('draft','published','hidden','deleted')
        NOT NULL DEFAULT 'draft',
    visibility ENUM('public','followers','private')
        NOT NULL DEFAULT 'public',
    published_at DATETIME NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    FOREIGN KEY (user_id)
        REFERENCES users(id) ON DELETE RESTRICT,

    FOREIGN KEY (category_id)
        REFERENCES literary_categories(id) ON DELETE RESTRICT,

    INDEX idx_literary_feed
        (section, status, visibility, published_at, id),

    INDEX idx_literary_author
        (user_id, status, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_unicode_ci;

CREATE TABLE literary_tags (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(60) NOT NULL UNIQUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_unicode_ci;

CREATE TABLE literary_post_tags (
    post_id BIGINT UNSIGNED NOT NULL,
    tag_id BIGINT UNSIGNED NOT NULL,

    PRIMARY KEY (post_id, tag_id),

    FOREIGN KEY (post_id)
        REFERENCES literary_posts(id) ON DELETE CASCADE,

    FOREIGN KEY (tag_id)
        REFERENCES literary_tags(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_unicode_ci;

CREATE TABLE literary_comments (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    post_id BIGINT UNSIGNED NOT NULL,
    user_id BIGINT UNSIGNED NOT NULL,
    content TEXT NOT NULL,
    status ENUM('active','hidden','deleted')
        NOT NULL DEFAULT 'active',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    FOREIGN KEY (post_id)
        REFERENCES literary_posts(id) ON DELETE CASCADE,

    FOREIGN KEY (user_id)
        REFERENCES users(id) ON DELETE RESTRICT,

    INDEX idx_literary_comments
        (post_id, status, created_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_unicode_ci;

CREATE TABLE literary_likes (
    post_id BIGINT UNSIGNED NOT NULL,
    user_id BIGINT UNSIGNED NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (post_id, user_id),

    FOREIGN KEY (post_id)
        REFERENCES literary_posts(id) ON DELETE CASCADE,

    FOREIGN KEY (user_id)
        REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_unicode_ci;

CREATE TABLE literary_bookmarks (
    user_id BIGINT UNSIGNED NOT NULL,
    post_id BIGINT UNSIGNED NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (user_id, post_id),

    FOREIGN KEY (user_id)
        REFERENCES users(id) ON DELETE CASCADE,

    FOREIGN KEY (post_id)
        REFERENCES literary_posts(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_unicode_ci;

CREATE TABLE user_follows (
    follower_id BIGINT UNSIGNED NOT NULL,
    following_id BIGINT UNSIGNED NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (follower_id, following_id),

    FOREIGN KEY (follower_id)
        REFERENCES users(id) ON DELETE CASCADE,

    FOREIGN KEY (following_id)
        REFERENCES users(id) ON DELETE CASCADE,

    CONSTRAINT chk_no_self_follow
        CHECK (follower_id <> following_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_unicode_ci;

CREATE TABLE literary_featured (
    post_id BIGINT UNSIGNED PRIMARY KEY,
    display_order INT UNSIGNED NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (post_id)
        REFERENCES literary_posts(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_unicode_ci;

CREATE TABLE literary_reports (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    reporter_id BIGINT UNSIGNED NOT NULL,
    post_id BIGINT UNSIGNED NULL,
    comment_id BIGINT UNSIGNED NULL,

    reason ENUM(
        'spam',
        'harassment',
        'inappropriate',
        'copyright',
        'other'
    ) NOT NULL,

    description VARCHAR(1000) NULL,

    status ENUM(
        'pending',
        'under_review',
        'resolved',
        'dismissed'
    ) NOT NULL DEFAULT 'pending',

    reviewed_by BIGINT UNSIGNED NULL,
    resolution VARCHAR(1000) NULL,
    reviewed_at DATETIME NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (reporter_id)
        REFERENCES users(id) ON DELETE RESTRICT,

    FOREIGN KEY (post_id)
        REFERENCES literary_posts(id) ON DELETE RESTRICT,

    FOREIGN KEY (comment_id)
        REFERENCES literary_comments(id) ON DELETE RESTRICT,

    FOREIGN KEY (reviewed_by)
        REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT chk_literary_report_target
        CHECK (
            (post_id IS NOT NULL AND comment_id IS NULL)
            OR
            (post_id IS NULL AND comment_id IS NOT NULL)
        ),

    INDEX idx_literary_reports
        (status, created_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_unicode_ci;

CREATE TABLE literary_moderation_logs (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    actor_id BIGINT UNSIGNED NULL,
    post_id BIGINT UNSIGNED NULL,
    comment_id BIGINT UNSIGNED NULL,
    report_id BIGINT UNSIGNED NULL,
    action VARCHAR(50) NOT NULL,
    reason VARCHAR(1000) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (actor_id)
        REFERENCES users(id) ON DELETE SET NULL,

    FOREIGN KEY (post_id)
        REFERENCES literary_posts(id) ON DELETE RESTRICT,

    FOREIGN KEY (comment_id)
        REFERENCES literary_comments(id) ON DELETE RESTRICT,

    FOREIGN KEY (report_id)
        REFERENCES literary_reports(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_unicode_ci;

CREATE TABLE writing_challenges (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    title VARCHAR(200) NOT NULL,
    description TEXT NOT NULL,
    starts_at DATETIME NOT NULL,
    ends_at DATETIME NOT NULL,
    status ENUM('draft','published','closed','cancelled')
        NOT NULL DEFAULT 'draft',
    created_by BIGINT UNSIGNED NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    FOREIGN KEY (created_by)
        REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT chk_writing_challenge_dates
        CHECK (ends_at > starts_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_unicode_ci;

CREATE TABLE writing_challenge_entries (
    challenge_id BIGINT UNSIGNED NOT NULL,
    post_id BIGINT UNSIGNED NOT NULL,
    submitted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (challenge_id, post_id),

    FOREIGN KEY (challenge_id)
        REFERENCES writing_challenges(id) ON DELETE CASCADE,

    FOREIGN KEY (post_id)
        REFERENCES literary_posts(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_unicode_ci;

INSERT INTO literary_categories
    (section, name, slug)
VALUES
    ('writer', 'Short Stories', 'short-stories'),
    ('writer', 'Poetry', 'poetry'),
    ('writer', 'Essays', 'essays'),
    ('writer', 'Creative Writing', 'creative-writing'),
    ('writer', 'Other', 'other'),
    ('community', 'Thoughts', 'thoughts'),
    ('community', 'Stories', 'stories'),
    ('community', 'Ideas', 'ideas'),
    ('community', 'Poetry', 'poetry'),
    ('community', 'Discussions', 'discussions');
