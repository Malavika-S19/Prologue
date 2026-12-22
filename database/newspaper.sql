-- PROLOGUE - THE READING CLUB
-- Module 6A: Prologue Weekly
-- Requires prologue_db.sql
-- Apply to the explicitly selected database.

-- =========================================
-- 1. NEWSPAPER ISSUES
-- =========================================

CREATE TABLE newspaper_issues (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,

    title VARCHAR(200) NOT NULL,

    issue_date DATE NOT NULL UNIQUE,

    editors_note TEXT NULL,

    cover_image_url VARCHAR(2048) NULL,

    pdf_url VARCHAR(2048) NULL,

    status ENUM(
        'draft',
        'scheduled',
        'published',
        'archived'
    ) NOT NULL DEFAULT 'draft',

    scheduled_at DATETIME NULL,

    published_at DATETIME NULL,

    archived_at DATETIME NULL,

    created_by BIGINT UNSIGNED NULL,

    updated_by BIGINT UNSIGNED NULL,

    created_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    updated_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    CONSTRAINT fk_newspaper_issue_creator
        FOREIGN KEY (created_by)
        REFERENCES users(id)
        ON DELETE SET NULL,

    CONSTRAINT fk_newspaper_issue_editor
        FOREIGN KEY (updated_by)
        REFERENCES users(id)
        ON DELETE SET NULL,

    CONSTRAINT chk_newspaper_issue_title
        CHECK (CHAR_LENGTH(TRIM(title)) > 0),

    CONSTRAINT chk_newspaper_issue_state
        CHECK (
            (
                status = 'draft'
                AND scheduled_at IS NULL
                AND published_at IS NULL
                AND archived_at IS NULL
            )
            OR
            (
                status = 'scheduled'
                AND scheduled_at IS NOT NULL
                AND published_at IS NULL
                AND archived_at IS NULL
            )
            OR
            (
                status = 'published'
                AND published_at IS NOT NULL
                AND archived_at IS NULL
            )
            OR
            (
                status = 'archived'
                AND published_at IS NOT NULL
                AND archived_at IS NOT NULL
                AND archived_at >= published_at
            )
        ),

    INDEX idx_newspaper_public_issues (
        status, issue_date, id
    ),

    INDEX idx_newspaper_scheduled (
        status, scheduled_at
    )

) ENGINE=InnoDB
DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_unicode_ci;


-- =========================================
-- 2. MEMBER SUBMISSIONS
-- =========================================

CREATE TABLE newspaper_submissions (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,

    user_id BIGINT UNSIGNED NOT NULL,

    title VARCHAR(200) NOT NULL,

    content MEDIUMTEXT NOT NULL,

    category ENUM(
        'poetry',
        'short_story',
        'essay',
        'creative_writing',
        'book_review'
    ) NOT NULL,

    author_name VARCHAR(200) NOT NULL,

    status ENUM(
        'pending',
        'approved',
        'rejected'
    ) NOT NULL DEFAULT 'pending',

    reviewed_by BIGINT UNSIGNED NULL,

    review_note VARCHAR(1000) NULL,

    reviewed_at DATETIME NULL,

    created_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    updated_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    CONSTRAINT fk_newspaper_submission_user
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE RESTRICT,

    CONSTRAINT fk_newspaper_submission_reviewer
        FOREIGN KEY (reviewed_by)
        REFERENCES users(id)
        ON DELETE SET NULL,

    CONSTRAINT chk_newspaper_submission_title
        CHECK (CHAR_LENGTH(TRIM(title)) > 0),

    CONSTRAINT chk_newspaper_submission_content
        CHECK (CHAR_LENGTH(TRIM(content)) > 0),

    CONSTRAINT chk_newspaper_submission_author
        CHECK (CHAR_LENGTH(TRIM(author_name)) > 0),

    CONSTRAINT chk_newspaper_submission_state
        CHECK (
            (
                status = 'pending'
                
                AND reviewed_at IS NULL
                AND review_note IS NULL
            )
            OR
            (
                status = 'approved'
                AND reviewed_at IS NOT NULL
            )
            OR
            (
                status = 'rejected'
                AND reviewed_at IS NOT NULL
                AND review_note IS NOT NULL
                AND CHAR_LENGTH(TRIM(review_note)) > 0
            )
        ),

    INDEX idx_newspaper_submission_user (
        user_id, created_at, id
    ),

    INDEX idx_newspaper_submission_review (
        status, created_at, id
    )

) ENGINE=InnoDB
DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_unicode_ci;


-- =========================================
-- 3. NEWSPAPER ARTICLES
-- =========================================

CREATE TABLE newspaper_articles (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,

    issue_id BIGINT UNSIGNED NOT NULL,

    submission_id BIGINT UNSIGNED NULL,

    title VARCHAR(200) NOT NULL,

    content MEDIUMTEXT NOT NULL,

    category ENUM(
        'book_review',
        'author_interview',
        'literary_news',
        'reading_recommendation',
        'poetry',
        'short_story',
        'essay',
        'creative_writing',
        'announcement'
    ) NOT NULL,

    author_name VARCHAR(200) NOT NULL,

    display_order INT UNSIGNED NOT NULL DEFAULT 0,

    created_by BIGINT UNSIGNED NULL,

    updated_by BIGINT UNSIGNED NULL,

    created_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    updated_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    UNIQUE KEY uq_newspaper_article_submission (
        submission_id
    ),

    CONSTRAINT fk_newspaper_article_issue
        FOREIGN KEY (issue_id)
        REFERENCES newspaper_issues(id)
        ON DELETE RESTRICT,

    CONSTRAINT fk_newspaper_article_submission
        FOREIGN KEY (submission_id)
        REFERENCES newspaper_submissions(id)
        ON DELETE RESTRICT,

    CONSTRAINT fk_newspaper_article_creator
        FOREIGN KEY (created_by)
        REFERENCES users(id)
        ON DELETE SET NULL,

    CONSTRAINT fk_newspaper_article_editor
        FOREIGN KEY (updated_by)
        REFERENCES users(id)
        ON DELETE SET NULL,

    CONSTRAINT chk_newspaper_article_title
        CHECK (CHAR_LENGTH(TRIM(title)) > 0),

    CONSTRAINT chk_newspaper_article_content
        CHECK (CHAR_LENGTH(TRIM(content)) > 0),

    CONSTRAINT chk_newspaper_article_author
        CHECK (CHAR_LENGTH(TRIM(author_name)) > 0),

    INDEX idx_newspaper_article_order (
        issue_id, display_order, id
    ),

    INDEX idx_newspaper_article_category (
        category, issue_id
    )

) ENGINE=InnoDB
DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_unicode_ci;

