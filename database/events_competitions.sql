
USE prologue_db;

-- =============================================
-- PROLOGUE: EVENTS AND COMPETITIONS
-- Uses the shared users table.
-- =============================================

-- 1. EVENTS
CREATE TABLE IF NOT EXISTS events (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    title VARCHAR(255) NOT NULL,
    description TEXT,
    event_type VARCHAR(100),
    location VARCHAR(255),
    start_date DATETIME NOT NULL,
    end_date DATETIME NOT NULL,
    registration_deadline DATETIME,
    capacity INT UNSIGNED,
    status ENUM('upcoming', 'ongoing', 'completed', 'cancelled')
        DEFAULT 'upcoming',
    created_by BIGINT UNSIGNED,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    INDEX idx_events_start_date (start_date),
    INDEX idx_events_status (status),

    CONSTRAINT fk_events_creator
        FOREIGN KEY (created_by)
        REFERENCES users(id)
        ON DELETE SET NULL
) ENGINE=InnoDB;


-- 2. EVENT REGISTRATIONS
CREATE TABLE IF NOT EXISTS event_registrations (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    event_id BIGINT UNSIGNED NOT NULL,
    user_id BIGINT UNSIGNED NOT NULL,
    registration_status ENUM('registered', 'cancelled', 'attended')
        DEFAULT 'registered',
    registered_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    UNIQUE KEY uq_event_user (event_id, user_id),
    INDEX idx_event_registrations_user (user_id),

    CONSTRAINT fk_event_registrations_event
        FOREIGN KEY (event_id)
        REFERENCES events(id)
        ON DELETE CASCADE,

    CONSTRAINT fk_event_registrations_user
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE CASCADE
) ENGINE=InnoDB;


-- 3. COMPETITIONS
CREATE TABLE IF NOT EXISTS competitions (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    event_id BIGINT UNSIGNED,
    title VARCHAR(255) NOT NULL,
    description TEXT,
    rules TEXT,
    start_date DATETIME NOT NULL,
    end_date DATETIME NOT NULL,
    submission_deadline DATETIME NOT NULL,
    status ENUM('upcoming', 'ongoing', 'judging', 'completed', 'cancelled')
        DEFAULT 'upcoming',
    created_by BIGINT UNSIGNED,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    INDEX idx_competitions_status (status),
    INDEX idx_competitions_dates (start_date, end_date),

    CONSTRAINT fk_competitions_event
        FOREIGN KEY (event_id)
        REFERENCES events(id)
        ON DELETE SET NULL,

    CONSTRAINT fk_competitions_creator
        FOREIGN KEY (created_by)
        REFERENCES users(id)
        ON DELETE SET NULL
) ENGINE=InnoDB;


-- 4. COMPETITION ENTRIES
CREATE TABLE IF NOT EXISTS competition_entries (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    competition_id BIGINT UNSIGNED NOT NULL,
    user_id BIGINT UNSIGNED NOT NULL,
    title VARCHAR(255) NOT NULL,
    description TEXT,
    submission_text LONGTEXT,
    submission_url VARCHAR(2048),
    status ENUM('submitted', 'withdrawn', 'accepted', 'rejected')
        DEFAULT 'submitted',
    submitted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    UNIQUE KEY uq_competition_user (competition_id, user_id),
    INDEX idx_competition_entries_user (user_id),

    CONSTRAINT fk_competition_entries_competition
        FOREIGN KEY (competition_id)
        REFERENCES competitions(id)
        ON DELETE CASCADE,

    CONSTRAINT fk_competition_entries_user
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE CASCADE
) ENGINE=InnoDB;


-- 5. COMPETITION RESULTS
CREATE TABLE IF NOT EXISTS competition_results (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    competition_id BIGINT UNSIGNED NOT NULL,
    entry_id BIGINT UNSIGNED NOT NULL,
    rank_position INT UNSIGNED NOT NULL,
    score DECIMAL(8,2),
    remarks TEXT,
    published_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    UNIQUE KEY uq_competition_entry (competition_id, entry_id),
    UNIQUE KEY uq_competition_rank (competition_id, rank_position),

    CONSTRAINT fk_competition_results_competition
        FOREIGN KEY (competition_id)
        REFERENCES competitions(id)
        ON DELETE CASCADE,

    CONSTRAINT fk_competition_results_entry
        FOREIGN KEY (entry_id)
        REFERENCES competition_entries(id)
        ON DELETE CASCADE
) ENGINE=InnoDB;
