"use strict";

const pool = require("../config/db");

const {
    checkIds,
    fail
} = require("./storyBookmarkModel");

const {
    validatePage,
    validBody
} = require("../validators/storyReadingValidator");

const PAGE_SIZE = 20;

const {
    GENRES,
    MOODS
} = require("../services/ai/storyGenerationRules");

const PUBLIC_ACCESS = `
    p.status = 'published'
    AND s.visibility = 'public'
    AND s.status = 'active'
    AND u.status = 'active'
    AND u.email_verified_at IS NOT NULL
`;

function validatePublicFilters(query) {
    if (!validBody(query, [
        "page",
        "storyType",
        "language",
        "length",
        "genre",
        "mood"
    ])) {
        return null;
    }

    const page = validatePage(query.page);

    if (page === null) {
        return null;
    }

    const storyType = query.storyType === undefined
        ? null
        : query.storyType;

    const language = query.language === undefined
        ? null
        : query.language;

    const length = query.length === undefined
        ? null
        : query.length;

    if (
        storyType !== null &&
        !["normal", "interactive"].includes(storyType)
    ) {
        return null;
    }

    if (
        language !== null &&
        (
            typeof language !== "string" ||
            !/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/.test(language)
        )
    ) {
        return null;
    }

    if (
        length !== null &&
        !["short", "medium", "long"].includes(length)
    ) {
        return null;
    }

    const genre = query.genre === undefined ? null : query.genre;
    const mood = query.mood === undefined ? null : query.mood;

    if (
        (genre !== null && !GENRES.includes(genre)) ||
        (mood !== null && !MOODS.includes(mood))
    ) {
        return null;
    }

    return {
        page,
        genre,
        mood,
        storyType,
        language,
        length
    };
}

function formatPublication(row) {
    return {
        ...row,
        versionNumber: Number(row.versionNumber),
        allowReaderBranching:
            Number(row.allowReaderBranching) === 1,
        allowContributions:
            Number(row.allowContributions) === 1,
        aiGenerated: true
    };
}

async function listPublicStories(query = {}) {
    const filters = validatePublicFilters(query);

    if (!filters) {
        fail("INVALID_PUBLICATION_INPUT");
    }

    const [rows] = await pool.execute(`
        SELECT
            CAST(p.id AS CHAR) AS publicationId,
            CAST(p.story_id AS CHAR) AS storyId,
            p.version_number AS versionNumber,
            d.title,
            d.description,
            d.story_type AS storyType,
            d.language,
            d.story_length AS storyLength,
            d.genre,
            d.mood,
            d.allow_reader_branching AS allowReaderBranching,
            d.allow_contributions AS allowContributions,
            u.username AS authorUsername,
            p.published_at AS publishedAt,
            CAST(c.id AS CHAR) AS rootSnapshotId
        FROM story_publications p
        JOIN ai_stories s
          ON s.id = p.story_id
        JOIN users u
          ON u.id = s.user_id
        JOIN story_publication_details d
          ON d.publication_id = p.id
        JOIN story_publication_chapters c
          ON c.publication_id = p.id
         AND c.parent_snapshot_id IS NULL
        WHERE ${PUBLIC_ACCESS}
          AND (? IS NULL OR d.story_type = ?)
          AND (? IS NULL OR d.language = ?)
          AND (? IS NULL OR d.story_length = ?)
          AND (? IS NULL OR d.genre = ?)
          AND (? IS NULL OR d.mood = ?)
        ORDER BY p.published_at DESC, p.id DESC
        LIMIT ? OFFSET ?
    `, [
        filters.storyType,
        filters.storyType,
        filters.language,
        filters.language,
        filters.length,
        filters.length,
        filters.genre,
        filters.genre,
        filters.mood,
        filters.mood,
        PAGE_SIZE + 1,
        (filters.page - 1) * PAGE_SIZE
    ]);

    return {
        page: filters.page,
        pageSize: PAGE_SIZE,
        hasMore: rows.length > PAGE_SIZE,
        stories: rows.slice(0, PAGE_SIZE)
            .map(formatPublication)
    };
}

async function getPublicStory(storyId) {
    checkIds(storyId);

    const [rows] = await pool.execute(`
        SELECT
            CAST(p.id AS CHAR) AS publicationId,
            CAST(p.story_id AS CHAR) AS storyId,
            p.version_number AS versionNumber,
            d.title,
            d.description,
            d.story_type AS storyType,
            d.language,
            d.story_length AS storyLength,
            d.genre,
            d.mood,
            d.allow_reader_branching AS allowReaderBranching,
            d.allow_contributions AS allowContributions,
            u.username AS authorUsername,
            p.published_at AS publishedAt,
            CAST(c.id AS CHAR) AS rootSnapshotId
        FROM story_publications p
        JOIN ai_stories s
          ON s.id = p.story_id
        JOIN users u
          ON u.id = s.user_id
        JOIN story_publication_details d
          ON d.publication_id = p.id
        JOIN story_publication_chapters c
          ON c.publication_id = p.id
         AND c.parent_snapshot_id IS NULL
        WHERE p.story_id = ?
          AND ${PUBLIC_ACCESS}
    `, [storyId]);

    if (!rows.length) {
        fail("PUBLICATION_NOT_FOUND");
    }

    return formatPublication(rows[0]);
}

async function getPublicChapter(
    publicationId, snapshotId
) {
    checkIds(publicationId, snapshotId);

    const [rows] = await pool.execute(`
        SELECT
            CAST(c.id AS CHAR) AS snapshotId,
            CAST(c.publication_id AS CHAR) AS publicationId,
            CAST(p.story_id AS CHAR) AS storyId,
            CAST(c.parent_snapshot_id AS CHAR) AS parentSnapshotId,
            c.chapter_number AS chapterNumber,
            c.title,
            c.content,
            c.is_ending AS isEnding,
            d.allow_reader_branching AS allowReaderBranching,
            d.allow_contributions AS allowContributions,
            CAST(ch.id AS CHAR) AS choiceId,
            CAST(ch.next_snapshot_id AS CHAR) AS nextSnapshotId,
            ch.choice_type AS choiceType,
            ch.choice_text AS choiceText,
            ch.display_order AS displayOrder
        FROM story_publication_chapters c
        JOIN story_publications p
          ON p.id = c.publication_id
        JOIN ai_stories s
          ON s.id = p.story_id
        JOIN users u
          ON u.id = s.user_id
        JOIN story_publication_details d
          ON d.publication_id = p.id
        LEFT JOIN story_publication_choices ch
          ON ch.publication_id = c.publication_id
         AND ch.chapter_snapshot_id = c.id
        WHERE c.publication_id = ?
          AND c.id = ?
          AND ${PUBLIC_ACCESS}
        ORDER BY ch.display_order ASC, ch.id ASC
    `, [publicationId, snapshotId]);

    if (!rows.length) {
        fail("PUBLICATION_CHAPTER_NOT_FOUND");
    }

    const first = rows[0];

    const choices = rows
        .filter(row => row.choiceId !== null)
        .map(row => ({
            choiceId: row.choiceId,
            choiceText: row.choiceText,
            choiceType: row.choiceType,
            nextSnapshotId: row.nextSnapshotId,
            displayOrder: row.displayOrder,
            available: row.nextSnapshotId !== null
        }));

    return {
        snapshotId: first.snapshotId,
        publicationId: first.publicationId,
        storyId: first.storyId,
        parentSnapshotId: first.parentSnapshotId,
        chapterNumber: Number(first.chapterNumber),
        title: first.title,
        content: first.content,
        isEnding: Number(first.isEnding) === 1,
        allowReaderBranching:
            Number(first.allowReaderBranching) === 1,
        allowContributions:
            Number(first.allowContributions) === 1,
        aiGenerated: true,
        choices
    };
}

module.exports = {
    validatePublicFilters,
    listPublicStories,
    getPublicStory,
    getPublicChapter
};
