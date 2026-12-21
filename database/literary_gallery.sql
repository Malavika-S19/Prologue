ALTER TABLE literary_categories
    MODIFY section ENUM('writer','community','gallery')
    NOT NULL;

ALTER TABLE literary_posts
    MODIFY section ENUM('writer','community','gallery')
    NOT NULL;

CREATE TABLE gallery_templates (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    slug VARCHAR(100) NOT NULL UNIQUE,
    background_color CHAR(7) NOT NULL,
    text_color CHAR(7) NOT NULL,
    font_family ENUM('serif','sans-serif','monospace')
        NOT NULL DEFAULT 'serif',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_unicode_ci;

CREATE TABLE gallery_card_details (
    post_id BIGINT UNSIGNED PRIMARY KEY,
    template_id BIGINT UNSIGNED NOT NULL,
    caption VARCHAR(1000) NULL,
    attribution VARCHAR(200) NULL,
    background_color CHAR(7) NULL,
    text_color CHAR(7) NULL,
    font_family ENUM('serif','sans-serif','monospace') NULL,
    text_alignment ENUM('left','center','right')
        NOT NULL DEFAULT 'center',

    FOREIGN KEY (post_id)
        REFERENCES literary_posts(id)
        ON DELETE CASCADE,

    FOREIGN KEY (template_id)
        REFERENCES gallery_templates(id)
        ON DELETE RESTRICT,

    INDEX idx_gallery_template (template_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_unicode_ci;

INSERT INTO literary_categories
    (section, name, slug)
VALUES
    ('gallery', 'Quotations', 'quotations'),
    ('gallery', 'Poetry', 'poetry'),
    ('gallery', 'Reflections', 'reflections'),
    ('gallery', 'Short Thoughts', 'short-thoughts');

INSERT INTO gallery_templates
    (name, slug, background_color, text_color, font_family)
VALUES
    ('Classic Paper', 'classic-paper',
        '#F5EBDD', '#35271E', 'serif'),

    ('Midnight', 'midnight',
        '#18212F', '#F4F1EA', 'serif'),

    ('Forest', 'forest',
        '#233D32', '#F2EDE3', 'serif'),

    ('Rose', 'rose',
        '#F4DFE3', '#532C38', 'serif'),

    ('Minimal', 'minimal',
        '#F2F2F2', '#242424', 'sans-serif'),

    ('Warm Earth', 'warm-earth',
        '#654738', '#FFF2DF', 'serif');
