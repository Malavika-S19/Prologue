
const pool = require("../config/db");

// Get all available achievements
const getAllAchievements = async () => {
    const [rows] = await pool.query(
        `SELECT id, name, description, achievement_type,
                threshold_value, created_at
         FROM achievements
         ORDER BY id ASC`
    );

    return rows;
};

// Get achievements earned by a user
const getUserAchievements = async (userId) => {
    const [rows] = await pool.query(
        `SELECT
            ua.id,
            ua.achievement_id,
            a.name,
            a.description,
            a.achievement_type,
            a.threshold_value,
            ua.earned_at
         FROM user_achievements ua
         JOIN achievements a
            ON ua.achievement_id = a.id
         WHERE ua.user_id = ?
         ORDER BY ua.earned_at DESC`,
        [userId]
    );

    return rows;
};

// Get one achievement by ID
const getAchievementById = async (achievementId) => {
    const [rows] = await pool.query(
        `SELECT id, name, description, achievement_type,
                threshold_value, created_at
         FROM achievements
         WHERE id = ?`,
        [achievementId]
    );

    return rows[0] || null;
};

// Automatically award book-completion achievements.
// A book counts if completed in a reading list OR progress is 100%.
// UNION prevents counting the same book twice.
const awardBookCompletionAchievements = async (userId) => {
    const [rows] = await pool.query(
        `SELECT COUNT(*) AS completed_books
         FROM (
             SELECT rli.book_id
             FROM reading_list_items rli
             JOIN reading_lists rl
                ON rl.id = rli.list_id
             WHERE rl.user_id = ?
               AND rli.status = 'completed'

             UNION

             SELECT rp.book_id
             FROM reading_progress rp
             WHERE rp.user_id = ?
               AND rp.progress_percent >= 100
         ) AS completed`,
        [userId, userId]
    );

    const completedBooks = Number(rows[0].completed_books);

    const [result] = await pool.query(
        `INSERT IGNORE INTO user_achievements
            (user_id, achievement_id)
         SELECT ?, id
         FROM achievements
         WHERE achievement_type = 'books_completed'
           AND threshold_value <= ?`,
        [userId, completedBooks]
    );

    return {
        completedBooks,
        newlyAwarded: result.affectedRows
    };
};

// Automatically award page-reading achievements
const awardPagesReadAchievements = async (userId) => {
    const [rows] = await pool.query(
        `SELECT COALESCE(SUM(pages_read), 0) AS total_pages_read
         FROM reading_history
         WHERE user_id = ?`,
        [userId]
    );

    const totalPagesRead = Number(rows[0].total_pages_read);

    const [result] = await pool.query(
        `INSERT IGNORE INTO user_achievements
            (user_id, achievement_id)
         SELECT ?, id
         FROM achievements
         WHERE achievement_type = 'pages_read'
           AND threshold_value <= ?`,
        [userId, totalPagesRead]
    );

    return {
        totalPagesRead,
        newlyAwarded: result.affectedRows
    };
};

// Calculate the longest consecutive reading streak
const calculateReadingStreak = (dates) => {
    if (!dates.length) {
        return 0;
    }

    let longestStreak = 1;
    let currentStreak = 1;

    for (let i = 1; i < dates.length; i++) {
        const previousDate = new Date(
            `${dates[i - 1]}T00:00:00Z`
        );

        const currentDate = new Date(
            `${dates[i]}T00:00:00Z`
        );

        const difference =
            (currentDate - previousDate) /
            (1000 * 60 * 60 * 24);

        if (difference === 1) {
            currentStreak++;
        } else if (difference > 1) {
            currentStreak = 1;
        }

        longestStreak = Math.max(
            longestStreak,
            currentStreak
        );
    }

    return longestStreak;
};

// Automatically award reading-streak achievements
const awardReadingStreakAchievements = async (userId) => {
    const [rows] = await pool.query(
        `SELECT DISTINCT activity_date
         FROM reading_history
         WHERE user_id = ?
         ORDER BY activity_date ASC`,
        [userId]
    );

    const dates = rows.map(row => {
        if (row.activity_date instanceof Date) {
            return row.activity_date.toISOString().slice(0, 10);
        }

        return String(row.activity_date).slice(0, 10);
    });

    const longestStreak = calculateReadingStreak(dates);

    const [result] = await pool.query(
        `INSERT IGNORE INTO user_achievements
            (user_id, achievement_id)
         SELECT ?, id
         FROM achievements
         WHERE achievement_type = 'reading_streak'
           AND threshold_value <= ?`,
        [userId, longestStreak]
    );

    return {
        longestStreak,
        newlyAwarded: result.affectedRows
    };
};

// Automatically award achievements for approved reviews only.
// Call this after a review has successfully been approved.
const awardApprovedReviewAchievements = async (userId) => {
    const [rows] = await pool.query(
        `SELECT COUNT(*) AS approved_reviews
         FROM book_reviews
         WHERE user_id = ?
           AND moderation_status = 'approved'`,
        [userId]
    );

    const approvedReviews = Number(rows[0].approved_reviews);

    const [result] = await pool.query(
        `INSERT IGNORE INTO user_achievements
            (user_id, achievement_id)
         SELECT ?, id
         FROM achievements
         WHERE achievement_type = 'reviews_written'
           AND threshold_value <= ?`,
        [userId, approvedReviews]
    );

    return {
        approvedReviews,
        newlyAwarded: result.affectedRows
    };
};

module.exports = {
    getAllAchievements,
    getUserAchievements,
    getAchievementById,
    awardBookCompletionAchievements,
    awardPagesReadAchievements,
    awardReadingStreakAchievements,
    awardApprovedReviewAchievements
};
