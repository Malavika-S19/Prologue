USE prologue_db;

-- ==========================================
-- AI DAILY CREDIT USAGE
-- ==========================================

CREATE TABLE IF NOT EXISTS ai_daily_usage (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,

    user_id BIGINT UNSIGNED NOT NULL,
    usage_date DATE NOT NULL,

    credit_limit SMALLINT UNSIGNED NOT NULL DEFAULT 10,
    used_credits SMALLINT UNSIGNED NOT NULL DEFAULT 0,
    reserved_credits SMALLINT UNSIGNED NOT NULL DEFAULT 0,

    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    CONSTRAINT uq_ai_daily_user_date
        UNIQUE (user_id, usage_date),

    CONSTRAINT uq_ai_daily_identity
        UNIQUE (user_id, usage_date, id),

    CONSTRAINT fk_ai_daily_user
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE CASCADE,

    CONSTRAINT chk_ai_daily_limit
        CHECK (credit_limit > 0),

    CONSTRAINT chk_ai_daily_balance
        CHECK (
            used_credits + reserved_credits <= credit_limit
        ),

    INDEX idx_ai_daily_date (usage_date)

) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;


-- ==========================================
-- AI GENERATION REQUESTS
-- ==========================================

CREATE TABLE IF NOT EXISTS ai_generation_requests (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,

    user_id BIGINT UNSIGNED NOT NULL,
    daily_usage_id BIGINT UNSIGNED NOT NULL,
    usage_date DATE NOT NULL,

    story_id BIGINT UNSIGNED NULL,
    result_chapter_id BIGINT UNSIGNED NULL,

    idempotency_key VARCHAR(100)
        CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

    request_hash CHAR(64)
        CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

    operation ENUM(
        'normal_short',
        'normal_medium',
        'normal_long',
        'interactive_start',
        'continue_chapter',
        'generate_branch',
        'generate_ending'
    ) NOT NULL,

    credit_cost SMALLINT UNSIGNED NOT NULL,

    status ENUM(
        'reserved',
        'processing',
        'succeeded',
        'failed',
        'cancelled'
    ) NOT NULL DEFAULT 'reserved',

    credit_status ENUM(
        'reserved',
        'charged',
        'released'
    ) NOT NULL DEFAULT 'reserved',

    failure_code VARCHAR(100) NULL,

    reserved_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    started_at DATETIME NULL,
    completed_at DATETIME NULL,
    reservation_expires_at DATETIME NOT NULL,

    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    CONSTRAINT uq_ai_request_idempotency
        UNIQUE (user_id, idempotency_key),

    CONSTRAINT fk_ai_request_daily
        FOREIGN KEY (
            user_id, usage_date, daily_usage_id
        )
        REFERENCES ai_daily_usage (
            user_id, usage_date, id
        )
        ON DELETE RESTRICT,

    CONSTRAINT fk_ai_request_story
        FOREIGN KEY (story_id)
        REFERENCES ai_stories(id)
        ON DELETE RESTRICT,

    CONSTRAINT fk_ai_request_chapter
        FOREIGN KEY (story_id, result_chapter_id)
        REFERENCES story_chapters(story_id, id)
        ON DELETE RESTRICT,

    CONSTRAINT chk_ai_request_cost
        CHECK (
            (operation = 'normal_medium' AND credit_cost = 2)
            OR
            (operation = 'normal_long' AND credit_cost = 3)
            OR
            (
                operation IN (
                    'normal_short',
                    'interactive_start',
                    'continue_chapter',
                    'generate_branch',
                    'generate_ending'
                )
                AND credit_cost = 1
            )
        ),

    CONSTRAINT chk_ai_request_credit_state
        CHECK (
            (
                status IN ('reserved', 'processing')
                AND credit_status = 'reserved'
                AND completed_at IS NULL
            )
            OR
            (
                status = 'succeeded'
                AND credit_status = 'charged'
                AND completed_at IS NOT NULL
                AND story_id IS NOT NULL
                AND result_chapter_id IS NOT NULL
            )
            OR
            (
                status IN ('failed', 'cancelled')
                AND credit_status = 'released'
                AND completed_at IS NOT NULL
            )
        ),

    CONSTRAINT chk_ai_request_chapter_story
        CHECK (
            result_chapter_id IS NULL
            OR story_id IS NOT NULL
        ),

    CONSTRAINT chk_ai_request_expiry
        CHECK (
            reservation_expires_at > reserved_at
        ),

    CONSTRAINT chk_ai_request_started
        CHECK (
            started_at IS NULL
            OR started_at >= reserved_at
        ),

    CONSTRAINT chk_ai_request_completed
        CHECK (
            completed_at IS NULL
            OR (
                completed_at >= reserved_at
                AND (
                    started_at IS NULL
                    OR completed_at >= started_at
                )
            )
        ),

    CONSTRAINT chk_ai_request_key
        CHECK (
            CHAR_LENGTH(TRIM(idempotency_key)) > 0
        ),

    CONSTRAINT chk_ai_request_hash
        CHECK (
            request_hash REGEXP '^[0-9a-f]{64}$'
        ),

    INDEX idx_ai_request_user_created (
        user_id, created_at
    ),

    INDEX idx_ai_request_expiry (
        status, reservation_expires_at
    ),

    INDEX idx_ai_request_story (
        story_id, created_at
    )

) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;


-- ==========================================
-- AI PROVIDER ATTEMPTS
-- ==========================================

CREATE TABLE IF NOT EXISTS ai_provider_attempts (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,

    request_id BIGINT UNSIGNED NOT NULL,

    attempt_number SMALLINT UNSIGNED NOT NULL,

    provider ENUM(
        'gemini',
        'groq'
    ) NOT NULL,

    model_name VARCHAR(150) NOT NULL,

    status ENUM(
        'started',
        'succeeded',
        'failed',
        'timeout',
        'rate_limited',
        'safety_refused'
    ) NOT NULL DEFAULT 'started',

    provider_request_id VARCHAR(255) NULL,

    input_tokens INT UNSIGNED NULL,
    output_tokens INT UNSIGNED NULL,

    latency_ms INT UNSIGNED NULL,
    http_status SMALLINT UNSIGNED NULL,

    error_code VARCHAR(100) NULL,

    started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at DATETIME NULL,

    success_marker TINYINT
        GENERATED ALWAYS AS (
            CASE
                WHEN status = 'succeeded' THEN 1
                ELSE NULL
            END
        ) STORED,

    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT uq_ai_provider_attempt
        UNIQUE (request_id, attempt_number),

    CONSTRAINT uq_ai_provider_success
        UNIQUE (request_id, success_marker),

    CONSTRAINT fk_ai_provider_request
        FOREIGN KEY (request_id)
        REFERENCES ai_generation_requests(id)
        ON DELETE CASCADE,

    CONSTRAINT chk_ai_provider_attempt_number
        CHECK (attempt_number > 0),

    CONSTRAINT chk_ai_provider_model
        CHECK (
            CHAR_LENGTH(TRIM(model_name)) > 0
        ),

    CONSTRAINT chk_ai_provider_http_status
        CHECK (
            http_status IS NULL
            OR http_status BETWEEN 100 AND 599
        ),

    CONSTRAINT chk_ai_provider_completion
        CHECK (
            (
                status = 'started'
                AND completed_at IS NULL
            )
            OR
            (
                status <> 'started'
                AND completed_at IS NOT NULL
                AND completed_at >= started_at
            )
        ),

    INDEX idx_ai_provider_status (
        provider, status, started_at
    ),

    INDEX idx_ai_provider_started (
        started_at
    )

) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;