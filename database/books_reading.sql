
USE prologue_db;

-- =====================================================
-- PROLOGUE: BOOKS AND READING MANAGEMENT
-- CREATE TABLE IF NOT EXISTS
-- Uses the shared users table.
-- Does not create users, roles or profiles.
-- =====================================================

-- 1. CATEGORIES
CREATE TABLE IF NOT EXISTS categories (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE,
    description TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;


-- 2. GENRES (SHARED WITH AI STORIES)
CREATE TABLE IF NOT EXISTS genres (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE,
    description TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;


-- 3. MOODS (SHARED WITH AI STORIES)
CREATE TABLE IF NOT EXISTS moods (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE,
    description TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;


-- 4. BOOKS
CREATE TABLE IF NOT EXISTS books (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    category_id BIGINT UNSIGNED,
    title VARCHAR(255) NOT NULL,
    author VARCHAR(255) NOT NULL,
    isbn VARCHAR(20) UNIQUE,
    description TEXT,
    publisher VARCHAR(255),
    publication_date DATE,
    cover_image_url VARCHAR(2048),
    page_count INT UNSIGNED,
    is_active TINYINT(1) DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    CONSTRAINT fk_books_category
        FOREIGN KEY (category_id)
        REFERENCES categories(id)
        ON DELETE SET NULL
) ENGINE=InnoDB;


-- 5. BOOK GENRES
CREATE TABLE IF NOT EXISTS book_genres (
    book_id BIGINT UNSIGNED NOT NULL,
    genre_id BIGINT UNSIGNED NOT NULL,

    PRIMARY KEY (book_id, genre_id),

    CONSTRAINT fk_book_genres_book
        FOREIGN KEY (book_id)
        REFERENCES books(id)
        ON DELETE CASCADE,

    CONSTRAINT fk_book_genres_genre
        FOREIGN KEY (genre_id)
        REFERENCES genres(id)
        ON DELETE CASCADE
) ENGINE=InnoDB;


-- 6. BOOK MOODS
CREATE TABLE IF NOT EXISTS book_moods (
    book_id BIGINT UNSIGNED NOT NULL,
    mood_id BIGINT UNSIGNED NOT NULL,

    PRIMARY KEY (book_id, mood_id),

    CONSTRAINT fk_book_moods_book
        FOREIGN KEY (book_id)
        REFERENCES books(id)
        ON DELETE CASCADE,

    CONSTRAINT fk_book_moods_mood
        FOREIGN KEY (mood_id)
        REFERENCES moods(id)
        ON DELETE CASCADE
) ENGINE=InnoDB;


-- 7. READING LISTS
CREATE TABLE IF NOT EXISTS reading_lists (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT UNSIGNED NOT NULL,
    name VARCHAR(150) NOT NULL,
    description TEXT,
    is_public TINYINT(1) DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    CONSTRAINT fk_reading_lists_user
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE CASCADE
) ENGINE=InnoDB;


-- 8. READING LIST ITEMS
CREATE TABLE IF NOT EXISTS reading_list_items (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    list_id BIGINT UNSIGNED NOT NULL,
    book_id BIGINT UNSIGNED NOT NULL,
    status ENUM(
        'want_to_read',
        'currently_reading',
        'completed',
        'paused'
    ) DEFAULT 'want_to_read',
    added_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    UNIQUE KEY unique_list_book (list_id, book_id),

    CONSTRAINT fk_reading_list_items_list
        FOREIGN KEY (list_id)
        REFERENCES reading_lists(id)
        ON DELETE CASCADE,

    CONSTRAINT fk_reading_list_items_book
        FOREIGN KEY (book_id)
        REFERENCES books(id)
        ON DELETE CASCADE
) ENGINE=InnoDB;


-- 9. READING PROGRESS
CREATE TABLE IF NOT EXISTS reading_progress (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT UNSIGNED NOT NULL,
    book_id BIGINT UNSIGNED NOT NULL,
    current_page INT UNSIGNED DEFAULT 0,
    status ENUM(
        'want_to_read',
        'currently_reading',
        'completed',
        'paused'
    ) DEFAULT 'want_to_read',
    started_at DATETIME,
    completed_at DATETIME,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    UNIQUE KEY unique_user_book_progress (user_id, book_id),

    CONSTRAINT fk_reading_progress_user
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE CASCADE,

    CONSTRAINT fk_reading_progress_book
        FOREIGN KEY (book_id)
        REFERENCES books(id)
        ON DELETE CASCADE
) ENGINE=InnoDB;


-- 10. READING HISTORY
CREATE TABLE IF NOT EXISTS reading_history (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT UNSIGNED NOT NULL,
    book_id BIGINT UNSIGNED NOT NULL,
    pages_read INT UNSIGNED DEFAULT 0,
    activity_date DATE NOT NULL,
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_reading_history_user
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE CASCADE,

    CONSTRAINT fk_reading_history_book
        FOREIGN KEY (book_id)
        REFERENCES books(id)
        ON DELETE CASCADE
) ENGINE=InnoDB;


-- 11. BOOK REVIEWS AND RATINGS
CREATE TABLE IF NOT EXISTS book_reviews (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT UNSIGNED NOT NULL,
    book_id BIGINT UNSIGNED NOT NULL,
    rating TINYINT UNSIGNED NOT NULL,
    review_text TEXT,
    contains_spoilers TINYINT(1) DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    UNIQUE KEY unique_user_book_review (user_id, book_id),

    CONSTRAINT chk_book_review_rating
        CHECK (rating BETWEEN 1 AND 5),

    CONSTRAINT fk_book_reviews_user
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE CASCADE,

    CONSTRAINT fk_book_reviews_book
        FOREIGN KEY (book_id)
        REFERENCES books(id)
        ON DELETE CASCADE
) ENGINE=InnoDB;


-- 12. READING GOALS
CREATE TABLE IF NOT EXISTS reading_goals (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT UNSIGNED NOT NULL,
    goal_type ENUM('books', 'pages') NOT NULL,
    target_value INT UNSIGNED NOT NULL,
    current_value INT UNSIGNED DEFAULT 0,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    status ENUM(
        'active',
        'completed',
        'cancelled'
    ) DEFAULT 'active',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_reading_goals_user
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE CASCADE
) ENGINE=InnoDB;


-- 13. ACHIEVEMENTS
CREATE TABLE IF NOT EXISTS achievements (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(150) NOT NULL UNIQUE,
    description TEXT,
    achievement_type VARCHAR(100) NOT NULL,
    threshold_value INT UNSIGNED DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;


-- 14. USER ACHIEVEMENTS
CREATE TABLE IF NOT EXISTS user_achievements (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT UNSIGNED NOT NULL,
    achievement_id BIGINT UNSIGNED NOT NULL,
    earned_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    UNIQUE KEY unique_user_achievement (user_id, achievement_id),

    CONSTRAINT fk_user_achievements_user
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE CASCADE,

    CONSTRAINT fk_user_achievements_achievement
        FOREIGN KEY (achievement_id)
        REFERENCES achievements(id)
        ON DELETE CASCADE
) ENGINE=InnoDB;


-- =====================================================
-- END OF BOOKS AND READING MANAGEMENT SCHEMA
-- =====================================================
