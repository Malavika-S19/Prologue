"use strict";

async function cleanupPublicationFixtures(pool, fixtures) {
    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        const [environment] = await connection.query(`
            SELECT DATABASE() AS db,
                   CURRENT_USER() AS account
        `);

        if (
            environment[0].db !== "prologue_test_db" ||
            environment[0].account !==
                "prologue_test_app@localhost"
        ) {
            throw new Error("Unsafe cleanup environment");
        }

        const userIds = [];

        for (const fixture of fixtures) {
            const [users] = await connection.execute(`
                SELECT CAST(id AS CHAR) AS id
                FROM users
                WHERE id = ?
                  AND username = ?
                  AND email = ?
                FOR UPDATE
            `, [
                fixture.userId,
                fixture.username,
                fixture.email
            ]);

            if (users.length === 1) {
                userIds.push(users[0].id);
            }
        }

        if (!userIds.length) {
            await connection.commit();
            return;
        }

        const placeholders = userIds.map(() => "?").join(",");

        const storyScope = `
            SELECT id FROM ai_stories
            WHERE user_id IN (${placeholders})
        `;

        const publicationScope = `
            SELECT id FROM story_publications
            WHERE story_id IN (${storyScope})
        `;

        for (const table of [
            "story_publication_reading_history",
            "story_publication_reading_progress"
        ]) {
            await connection.execute(`
                DELETE FROM ${table}
                WHERE user_id IN (${placeholders})
                   OR publication_id IN (${publicationScope})
            `, [...userIds, ...userIds]);
        }

        await connection.execute(`
            DELETE FROM story_branch_origins
            WHERE branch_story_id IN (${storyScope})
              AND source_story_id IN (${storyScope})
        `, [...userIds, ...userIds]);

        for (const table of [
            "story_contributions",
            "story_reports",
            "story_moderation_logs"
        ]) {
            await connection.execute(`
                DELETE FROM ${table}
                WHERE story_id IN (${storyScope})
            `, userIds);
        }

        await connection.execute(`
            DELETE FROM story_publication_choices
            WHERE publication_id IN (${publicationScope})
        `, userIds);

        const [chapters] = await connection.execute(`
            SELECT CAST(id AS CHAR) AS id
            FROM story_publication_chapters
            WHERE publication_id IN (${publicationScope})
            ORDER BY chapter_number DESC, id DESC
        `, userIds);

        for (const chapter of chapters) {
            await connection.execute(`
                DELETE FROM story_publication_chapters
                WHERE id = ?
            `, [chapter.id]);
        }

        await connection.execute(`
            DELETE FROM story_publication_details
            WHERE publication_id IN (${publicationScope})
        `, userIds);

        await connection.execute(`
            DELETE FROM story_publications
            WHERE story_id IN (${storyScope})
        `, userIds);

        await connection.commit();

    } catch (error) {
        await connection.rollback();
        throw error;

    } finally {
        connection.release();
    }
}

module.exports = {
    cleanupPublicationFixtures
};
