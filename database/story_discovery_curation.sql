USE prologue_db;

CREATE TABLE story_featured (
    publication_id BIGINT UNSIGNED PRIMARY KEY,
    display_order INT UNSIGNED NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (publication_id)
        REFERENCES story_publications(id)
        ON DELETE CASCADE
);

CREATE TABLE story_curated_collections (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(150) NOT NULL UNIQUE,
    description VARCHAR(1000) NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE story_curated_items (
    collection_id BIGINT UNSIGNED NOT NULL,
    publication_id BIGINT UNSIGNED NOT NULL,
    display_order INT UNSIGNED NOT NULL DEFAULT 0,

    PRIMARY KEY (collection_id, publication_id),

    FOREIGN KEY (collection_id)
        REFERENCES story_curated_collections(id)
        ON DELETE CASCADE,

    FOREIGN KEY (publication_id)
        REFERENCES story_publications(id)
        ON DELETE CASCADE
);
