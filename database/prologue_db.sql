-- PROLOGUE - THE READING CLUB
-- Common Database Schema

CREATE DATABASE IF NOT EXISTS prologue_db
CHARACTER SET utf8mb4
COLLATE utf8mb4_unicode_ci;

USE prologue_db;

-- =========================================
-- TABLE 1: ROLES
-- =========================================

CREATE TABLE IF NOT EXISTS roles (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(30) NOT NULL UNIQUE,
    description VARCHAR(255),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Insert default roles

INSERT INTO roles (name, description)
VALUES
    ('user', 'Registered reader and writer'),
    ('moderator', 'Manages reported content'),
    ('admin', 'Manages the website')
ON DUPLICATE KEY UPDATE name = roles.name;
-- =========================================
-- TABLE 2: USERS
-- =========================================

CREATE TABLE IF NOT EXISTS users (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,

    role_id BIGINT UNSIGNED NOT NULL,

    full_name VARCHAR(100) NOT NULL,

    username VARCHAR(50) NOT NULL UNIQUE,

    email VARCHAR(254) NOT NULL UNIQUE,

    password_hash VARCHAR(255) NOT NULL,

    email_verified_at DATETIME DEFAULT NULL,

    status ENUM(
        'active',
        'suspended',
        'deactivated'
    ) NOT NULL DEFAULT 'active',

    onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE,

    last_login_at DATETIME DEFAULT NULL,

    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    CONSTRAINT fk_users_role
        FOREIGN KEY (role_id)
        REFERENCES roles(id)
        ON DELETE RESTRICT
        ON UPDATE RESTRICT
);
-- =========================================
-- TABLE 3: PROFILES
-- =========================================

CREATE TABLE IF NOT EXISTS profiles (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,

    user_id BIGINT UNSIGNED NOT NULL UNIQUE,

    display_name VARCHAR(100) NOT NULL,

    bio VARCHAR(1000) DEFAULT NULL,

    profile_picture_url VARCHAR(2048) DEFAULT NULL,

    website_url VARCHAR(2048) DEFAULT NULL,

    is_public BOOLEAN NOT NULL DEFAULT TRUE,

    show_reading_activity BOOLEAN NOT NULL DEFAULT FALSE,

    show_writing_activity BOOLEAN NOT NULL DEFAULT TRUE,

    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    CONSTRAINT fk_profiles_user
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE CASCADE
        ON UPDATE RESTRICT
);
-- =========================================
-- TABLE 4: USER PREFERENCES
-- =========================================

CREATE TABLE IF NOT EXISTS user_preferences (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,

    user_id BIGINT UNSIGNED NOT NULL,

    interest ENUM(
        'reading',
        'creative_writing',
        'ai_stories',
        'poetry',
        'literary_competitions',
        'book_discussions',
        'literary_events'
    ) NOT NULL,

    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT uq_user_interest
        UNIQUE (user_id, interest),

    CONSTRAINT fk_preferences_user
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE CASCADE
        ON UPDATE RESTRICT
);
-- =========================================
-- TABLE 5: EMAIL VERIFICATIONS
-- =========================================

CREATE TABLE IF NOT EXISTS email_verifications (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,

    user_id BIGINT UNSIGNED NOT NULL,

    otp_hash CHAR(64) NOT NULL,

    expires_at DATETIME NOT NULL,

    attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,

    verified_at DATETIME DEFAULT NULL,

    invalidated_at DATETIME DEFAULT NULL,

    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    INDEX idx_verification_user (user_id, created_at),

    INDEX idx_verification_expiry (expires_at),

    CONSTRAINT fk_verification_user
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE CASCADE
        ON UPDATE RESTRICT
);
-- =========================================
-- TABLE 6: PASSWORD RESET TOKENS
-- =========================================

CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,

    user_id BIGINT UNSIGNED NOT NULL,

    otp_hash CHAR(64) NOT NULL,

    expires_at DATETIME NOT NULL,

    attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,

    verified_at DATETIME DEFAULT NULL,

    reset_token_hash CHAR(64) DEFAULT NULL UNIQUE,

    reset_token_expires_at DATETIME DEFAULT NULL,

    used_at DATETIME DEFAULT NULL,

    invalidated_at DATETIME DEFAULT NULL,

    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    INDEX idx_password_reset_user (user_id, created_at),

    INDEX idx_password_reset_expiry (expires_at),

    CONSTRAINT fk_password_reset_user
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE CASCADE
        ON UPDATE RESTRICT
);
-- =========================================
-- TABLE 7: ROLE CHANGE LOGS
-- =========================================

CREATE TABLE IF NOT EXISTS role_change_logs (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,

    user_id BIGINT UNSIGNED NOT NULL,

    changed_by BIGINT UNSIGNED NOT NULL,

    old_role_id BIGINT UNSIGNED NOT NULL,

    new_role_id BIGINT UNSIGNED NOT NULL,

    reason VARCHAR(500) NOT NULL,

    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_role_log_user
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE RESTRICT
        ON UPDATE RESTRICT,

    CONSTRAINT fk_role_log_admin
        FOREIGN KEY (changed_by)
        REFERENCES users(id)
        ON DELETE RESTRICT
        ON UPDATE RESTRICT,

    CONSTRAINT fk_role_log_old_role
        FOREIGN KEY (old_role_id)
        REFERENCES roles(id)
        ON DELETE RESTRICT
        ON UPDATE RESTRICT,

    CONSTRAINT fk_role_log_new_role
        FOREIGN KEY (new_role_id)
        REFERENCES roles(id)
        ON DELETE RESTRICT
        ON UPDATE RESTRICT,

    CONSTRAINT chk_different_roles
        CHECK (old_role_id <> new_role_id)
);