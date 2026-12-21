"use strict";

const {
    checkIds,
    fail
} = require("./storyBookmarkModel");

async function checkPostAccess(connection, userId, postId) {
    checkIds(userId, postId);

    const [rows] = await connection.execute(`
        SELECT
            CAST(p.id AS CHAR) AS postId,
            CAST(p.user_id AS CHAR) AS authorId,
            p.section,
            p.visibility
        FROM literary_posts p
        JOIN users u ON u.id = p.user_id
        WHERE p.id = ?
          AND p.status = 'published'
          AND u.status = 'active'
          AND u.email_verified_at IS NOT NULL
          AND (
              p.visibility = 'public'
              OR p.user_id = ?
              OR (
                  p.visibility = 'followers'
                  AND EXISTS (
                      SELECT 1
                      FROM user_follows f
                      WHERE f.follower_id = ?
                        AND f.following_id = p.user_id
                  )
              )
          )
        FOR UPDATE
    `, [postId, userId, userId]);

    if (!rows.length) {
        fail("LIBRARY_STORY_NOT_FOUND");
    }

    return rows[0];
}

module.exports = { checkPostAccess };
