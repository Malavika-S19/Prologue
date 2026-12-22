
USE prologue_db;

-- 1. Daily Thoughts
CREATE TABLE IF NOT EXISTS daily_thoughts (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    thought_text TEXT NOT NULL,
    author VARCHAR(150) DEFAULT NULL,
    thought_date DATE NOT NULL,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY unique_thought_date (thought_date)
) ENGINE=InnoDB;

-- 2. User Favourites
CREATE TABLE IF NOT EXISTS user_favourites (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT UNSIGNED NOT NULL,
    favourite_type ENUM('book', 'thought') NOT NULL,
    favourite_id BIGINT UNSIGNED NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    UNIQUE KEY unique_user_favourite
        (user_id, favourite_type, favourite_id),

    INDEX idx_favourite_item (favourite_type, favourite_id),

    CONSTRAINT fk_favourites_user
        FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE CASCADE
) ENGINE=InnoDB;

-- 3. Literary Calendar
CREATE TABLE IF NOT EXISTS literary_calendar (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    title VARCHAR(255) NOT NULL,
    description TEXT DEFAULT NULL,
    event_date DATE NOT NULL,
    event_type ENUM(
        'author_birthday',
        'book_anniversary',
        'literary_event',
        'other'
    ) DEFAULT 'other',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_calendar_date (event_date)
) ENGINE=InnoDB;

-- 4. Contact Messages
CREATE TABLE IF NOT EXISTS contact_messages (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT UNSIGNED DEFAULT NULL,
    name VARCHAR(150) NOT NULL,
    email VARCHAR(255) NOT NULL,
    subject VARCHAR(255) NOT NULL,
    message TEXT NOT NULL,
    status ENUM('new', 'read', 'replied', 'closed')
        DEFAULT 'new',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    INDEX idx_contact_status (status),

    CONSTRAINT fk_contact_user
        FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE SET NULL
) ENGINE=InnoDB;
