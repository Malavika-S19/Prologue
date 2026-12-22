CREATE TABLE membership_plans (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    billing_period ENUM('monthly', 'yearly') NOT NULL,
    amount_minor INT UNSIGNED NOT NULL,
    currency CHAR(3) NOT NULL DEFAULT 'INR',
    benefits TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    CONSTRAINT uq_membership_plan_period
        UNIQUE (billing_period),

    CONSTRAINT chk_membership_plan_amount
        CHECK (amount_minor > 0),

    CONSTRAINT chk_membership_plan_name
        CHECK (CHAR_LENGTH(TRIM(name)) > 0),

    CONSTRAINT chk_membership_plan_currency
        CHECK (currency = 'INR'),

    CONSTRAINT chk_membership_plan_benefits
        CHECK (CHAR_LENGTH(TRIM(benefits)) > 0)
) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;


CREATE TABLE memberships (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT UNSIGNED NOT NULL,
    plan_id BIGINT UNSIGNED NULL,

    register_number VARCHAR(50) NOT NULL,
    department VARCHAR(100) NOT NULL,

    terms_version VARCHAR(50) NOT NULL,
    terms_accepted_at DATETIME NOT NULL,

    status ENUM(
        'pending',
        'active',
        'expired',
        'suspended'
    ) NOT NULL DEFAULT 'pending',

    joined_at DATETIME NULL,
    start_at DATETIME NULL,
    expires_at DATETIME NULL,

    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    CONSTRAINT uq_membership_user
        UNIQUE (user_id),

    CONSTRAINT uq_membership_register_number
        UNIQUE (register_number),

    CONSTRAINT fk_membership_user
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE RESTRICT,

    CONSTRAINT fk_membership_plan
        FOREIGN KEY (plan_id)
        REFERENCES membership_plans(id)
        ON DELETE RESTRICT,

    CONSTRAINT chk_membership_register_number
        CHECK (CHAR_LENGTH(TRIM(register_number)) > 0),

    CONSTRAINT chk_membership_department
        CHECK (CHAR_LENGTH(TRIM(department)) > 0),

    CONSTRAINT chk_membership_terms_version
        CHECK (CHAR_LENGTH(TRIM(terms_version)) > 0),

    CONSTRAINT chk_membership_dates
        CHECK (
            (
                status = 'pending'
                AND joined_at IS NULL
                AND start_at IS NULL
                AND expires_at IS NULL
            )
            OR
            (
                status IN ('active', 'expired', 'suspended')
                AND plan_id IS NOT NULL
                AND joined_at IS NOT NULL
                AND start_at IS NOT NULL
                AND expires_at IS NOT NULL
                AND joined_at <= start_at
                AND expires_at > start_at
            )
        ),

    INDEX idx_membership_expiry (
        status, expires_at
    )
) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;


CREATE TABLE payment_transactions (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    membership_id BIGINT UNSIGNED NOT NULL,
    plan_id BIGINT UNSIGNED NOT NULL,

    request_key CHAR(36)
        CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

    purpose ENUM(
        'activation',
        'renewal'
    ) NOT NULL,

    gateway VARCHAR(30) NOT NULL DEFAULT 'razorpay',

    gateway_mode ENUM(
        'test',
        'live'
    ) NOT NULL DEFAULT 'test',

    gateway_order_id VARCHAR(100)
        CHARACTER SET ascii COLLATE ascii_bin NULL,

    gateway_payment_id VARCHAR(100)
        CHARACTER SET ascii COLLATE ascii_bin NULL,

    amount_minor INT UNSIGNED NOT NULL,
    currency CHAR(3) NOT NULL DEFAULT 'INR',

    billing_period ENUM(
        'monthly',
        'yearly'
    ) NOT NULL,

    status ENUM(
        'creating',
        'created',
        'verified',
        'failed'
    ) NOT NULL DEFAULT 'creating',

    verified_at DATETIME NULL,
    applied_at DATETIME NULL,

    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    CONSTRAINT uq_payment_request
        UNIQUE (membership_id, request_key),

    CONSTRAINT uq_gateway_order
        UNIQUE (gateway, gateway_mode, gateway_order_id),

    CONSTRAINT uq_gateway_payment
        UNIQUE (gateway, gateway_mode, gateway_payment_id),

    CONSTRAINT fk_payment_membership
        FOREIGN KEY (membership_id)
        REFERENCES memberships(id)
        ON DELETE RESTRICT,

    CONSTRAINT fk_payment_plan
        FOREIGN KEY (plan_id)
        REFERENCES membership_plans(id)
        ON DELETE RESTRICT,

    CONSTRAINT chk_payment_amount
        CHECK (amount_minor > 0),

    CONSTRAINT chk_payment_currency
        CHECK (currency = 'INR'),

    CONSTRAINT chk_payment_created_order
        CHECK (
            status NOT IN ('created', 'verified')
            OR gateway_order_id IS NOT NULL
        ),

    CONSTRAINT chk_payment_verification
        CHECK (
            (
                status = 'verified'
                AND gateway_order_id IS NOT NULL
                AND gateway_payment_id IS NOT NULL
                AND verified_at IS NOT NULL
                AND applied_at IS NOT NULL
            )
            OR
            (
                status <> 'verified'
                AND verified_at IS NULL
                AND applied_at IS NULL
            )
        ),

    INDEX idx_payment_membership (
        membership_id, created_at, id
    ),

    INDEX idx_payment_status (
        status, created_at
    )
) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;


CREATE TABLE membership_renewals (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    membership_id BIGINT UNSIGNED NOT NULL,
    payment_id BIGINT UNSIGNED NOT NULL,

    previous_expires_at DATETIME NOT NULL,
    renewed_at DATETIME NOT NULL,
    new_expires_at DATETIME NOT NULL,

    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT uq_renewal_payment
        UNIQUE (payment_id),

    CONSTRAINT fk_renewal_membership
        FOREIGN KEY (membership_id)
        REFERENCES memberships(id)
        ON DELETE RESTRICT,

    CONSTRAINT fk_renewal_payment
        FOREIGN KEY (payment_id)
        REFERENCES payment_transactions(id)
        ON DELETE RESTRICT,

    CONSTRAINT chk_renewal_expiry
        CHECK (
            new_expires_at > previous_expires_at
            AND new_expires_at > renewed_at
        ),

    INDEX idx_membership_renewals (
        membership_id, renewed_at
    )
) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;
