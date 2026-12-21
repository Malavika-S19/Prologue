"use strict";

const pool = require("../config/db");

const {
    listPublicStories
} = require("./storyPublicQueryModel");

const {
    checkIds
} = require("./storyBookmarkModel");

const {
    getCredits,
    listStories
} = require("./aiStoryQueryModel");

const {
    listReadingStories
} = require("./storyReadingQueryModel");

const {
    listPublicReadingStories
} = require("./storyPublicReadingQueryModel");

async function getStoryOfTheDay() {
    const [rows] = await pool.execute(`
        SELECT
            CAST(p.id AS CHAR) AS publicationId,
            CAST(p.story_id AS CHAR) AS storyId,
            CAST(c.id AS CHAR) AS rootSnapshotId,
            d.title,
            d.description,
            d.story_type AS storyType,
            d.story_length AS storyLength,
            d.language,
            u.username AS authorUsername
        FROM story_publications p
        JOIN ai_stories s ON s.id = p.story_id
        JOIN users u ON u.id = s.user_id
        JOIN story_publication_details d
          ON d.publication_id = p.id
        JOIN story_publication_chapters c
          ON c.publication_id = p.id
         AND c.parent_snapshot_id IS NULL
        WHERE p.status = 'published'
          AND s.visibility = 'public'
          AND s.status = 'active'
          AND u.status = 'active'
          AND u.email_verified_at IS NOT NULL
        ORDER BY SHA2(
            CONCAT(
                DATE(UTC_TIMESTAMP() + INTERVAL 330 MINUTE),
                ':', p.id
            ), 256
        ), p.id
        LIMIT 1
    `);

    return rows.length
        ? { ...rows[0], aiGenerated: true }
        : null;
}

async function getDiscoveryHome() {
    const [daily, latest, short, interactive] =
        await Promise.all([
            getStoryOfTheDay(),
            listPublicStories(),
            listPublicStories({ length: "short" }),
            listPublicStories({ storyType: "interactive" })
        ]);

    return {
        storyOfTheDay: daily,
        featuredStories: await require("./storyCurationModel").listFeatured(),
        curatedCollections: await require("./storyCurationModel").listCollections(),
        latestStories: latest.stories.slice(0, 6),
        collections: [
            {
                key: "quick-reads",
                title: "Quick Reads",
                stories: short.stories.slice(0, 6)
            },
            {
                key: "interactive-adventures",
                title: "Interactive Adventures",
                stories: interactive.stories.slice(0, 6)
            }
        ]
    };
}

async function getStoryDashboard(userId) {
    checkIds(userId);

    const [
        credits,
        myStories,
        currentlyReading,
        completed,
        publicCurrentlyReading,
        publicCompleted
    ] = await Promise.all([
        getCredits(userId),
        listStories(userId),
        listReadingStories(userId, false),
        listReadingStories(userId, true),
        listPublicReadingStories(userId, false),
        listPublicReadingStories(userId, true)
    ]);

    return {
        credits,
        myStories,
        currentlyReading,
        completed,
        publicCurrentlyReading,
        publicCompleted
    };
}

module.exports = {
    getStoryOfTheDay,
    getDiscoveryHome,
    getStoryDashboard
};
