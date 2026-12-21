USE prologue_db;

ALTER TABLE ai_stories
    ADD COLUMN genre VARCHAR(30) NULL,
    ADD COLUMN mood VARCHAR(30) NULL;

ALTER TABLE story_publication_details
    ADD COLUMN genre VARCHAR(30) NULL,
    ADD COLUMN mood VARCHAR(30) NULL;

CREATE INDEX idx_publication_genre_mood
    ON story_publication_details (genre, mood);

CREATE INDEX idx_publication_mood
    ON story_publication_details (mood);
