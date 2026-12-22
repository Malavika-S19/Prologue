"use strict";

const {
    transaction,
    checkIds,
    fail
} = require("./storyBookmarkModel");

async function lockAdmin(connection, adminId) {
    checkIds(adminId);

    const [rows] = await connection.execute(`
        SELECT u.id
        FROM users u
        JOIN roles r ON r.id = u.role_id
        WHERE u.id = CAST(? AS UNSIGNED)
          AND u.status = 'active'
          AND u.email_verified_at IS NOT NULL
          AND r.name = 'admin'
        FOR UPDATE
    `, [adminId]);

    if (!rows.length) {
        fail("ADMIN_FORBIDDEN");
    }
}

async function getDashboard(adminId) {
    return transaction(async connection => {
        await lockAdmin(connection, adminId);

        async function summary(sql) {
            const [[row]] = await connection.query(sql);

            return Object.fromEntries(
                Object.entries(row).map(
                    ([key, value]) => [key, Number(value)]
                )
            );
        }

        const users = await summary(`
            SELECT
                COUNT(*) AS total,
                COUNT(CASE WHEN status = 'active'
                    THEN 1 END) AS active,
                COUNT(CASE WHEN status = 'suspended'
                    THEN 1 END) AS suspended,
                COUNT(CASE WHEN status = 'deactivated'
                    THEN 1 END) AS deactivated,
                COUNT(CASE WHEN email_verified_at IS NOT NULL
                    THEN 1 END) AS verified,
                COUNT(CASE WHEN email_verified_at IS NULL
                    THEN 1 END) AS unverified
            FROM users
        `);

        const stories = await summary(`
            SELECT
                COUNT(*) AS total,
                COUNT(CASE WHEN status = 'active'
                    THEN 1 END) AS active,
                COUNT(CASE WHEN status = 'active'
                    AND story_type = 'normal'
                    THEN 1 END) AS normal,
                COUNT(CASE WHEN status = 'active'
                    AND story_type = 'interactive'
                    THEN 1 END) AS interactive
            FROM ai_stories
        `);

        const publications = await summary(`
            SELECT
                COUNT(CASE WHEN p.status = 'pending_review'
                    THEN 1 END) AS pendingReview,
                COUNT(CASE WHEN p.status = 'published'
                    THEN 1 END) AS published,
                COUNT(CASE WHEN p.status = 'hidden'
                    THEN 1 END) AS hidden,
                COUNT(CASE WHEN p.status = 'rejected'
                    THEN 1 END) AS rejected
            FROM story_publications p
            JOIN ai_stories s ON s.id = p.story_id
            WHERE s.status = 'active'
        `);

        const literary = await summary(`
            SELECT
                COUNT(CASE WHEN section = 'writer'
                    AND status = 'published'
                    THEN 1 END) AS writerPosts,
                COUNT(CASE WHEN section = 'community'
                    AND status = 'published'
                    THEN 1 END) AS communityPosts,
                COUNT(CASE WHEN section = 'gallery'
                    AND status = 'published'
                    THEN 1 END) AS galleryCards,
                COUNT(CASE WHEN status = 'hidden'
                    THEN 1 END) AS hiddenPosts
            FROM literary_posts
        `);

        const comments = await summary(`
            SELECT
                COUNT(CASE WHEN status = 'active'
                    THEN 1 END) AS active,
                COUNT(CASE WHEN status = 'hidden'
                    THEN 1 END) AS hidden
            FROM literary_comments
        `);

        const reports = await summary(`
            SELECT
                COUNT(CASE WHEN status = 'pending'
                    THEN 1 END) AS pending,
                COUNT(CASE WHEN status = 'under_review'
                    THEN 1 END) AS underReview,
                COUNT(CASE WHEN status = 'resolved'
                    THEN 1 END) AS resolved,
                COUNT(CASE WHEN status = 'dismissed'
                    THEN 1 END) AS dismissed
            FROM literary_reports
        `);

        const storyReports = await summary(`
            SELECT
                COUNT(*) AS total,
                COUNT(CASE WHEN status = 'pending'
                    THEN 1 END) AS pending,
                COUNT(CASE WHEN status = 'under_review'
                    THEN 1 END) AS underReview,
                COUNT(CASE WHEN status = 'resolved'
                    THEN 1 END) AS resolved,
                COUNT(CASE WHEN status = 'dismissed'
                    THEN 1 END) AS dismissed
            FROM story_reports
        `);

        const memberships = await summary(`
            SELECT
                COUNT(*) AS total,
                COUNT(CASE WHEN status = 'pending'
                    THEN 1 END) AS pending,
                COUNT(CASE WHEN status = 'active'
                    AND expires_at > UTC_TIMESTAMP()
                    THEN 1 END) AS active,
                COUNT(CASE WHEN status = 'expired'
                    OR (status = 'active'
                    AND expires_at <= UTC_TIMESTAMP())
                    THEN 1 END) AS expired,
                COUNT(CASE WHEN status = 'suspended'
                    THEN 1 END) AS suspended
            FROM memberships
        `);

        const plans = await summary(`
            SELECT
                COUNT(*) AS total,
                COUNT(CASE WHEN is_active = TRUE
                    THEN 1 END) AS active
            FROM membership_plans
        `);

        const renewals = await summary(`
            SELECT COUNT(*) AS total
            FROM membership_renewals
        `);

        const payments = await summary(`
            SELECT
                COUNT(*) AS total,
                COUNT(CASE WHEN status IN ('creating','created')
                    THEN 1 END) AS unresolved,
                COUNT(CASE WHEN status = 'failed'
                    THEN 1 END) AS failed,
                COUNT(CASE WHEN status = 'verified'
                    AND gateway_mode = 'test'
                    THEN 1 END) AS verifiedTest,
                COUNT(CASE WHEN status = 'verified'
                    AND gateway_mode = 'live'
                    THEN 1 END) AS verifiedLive
            FROM payment_transactions
        `);

        const [[amounts]] = await connection.query(`
            SELECT
                CAST(COALESCE(SUM(
                    CASE WHEN status = 'verified'
                    AND gateway_mode = 'test'
                    THEN amount_minor ELSE 0 END
                ), 0) AS CHAR) AS verifiedTestAmountMinor,

                CAST(COALESCE(SUM(
                    CASE WHEN status = 'verified'
                    AND gateway_mode = 'live'
                    THEN amount_minor ELSE 0 END
                ), 0) AS CHAR) AS verifiedLiveAmountMinor

            FROM payment_transactions
        `);

        const newspaper = await summary(`
            SELECT
                COUNT(*) AS total,
                COUNT(CASE WHEN status = 'draft'
                    THEN 1 END) AS drafts,
                COUNT(CASE WHEN status = 'scheduled'
                    THEN 1 END) AS scheduled,
                COUNT(CASE WHEN status = 'published'
                    THEN 1 END) AS published,
                COUNT(CASE WHEN status = 'archived'
                    THEN 1 END) AS archived
            FROM newspaper_issues
        `);

        const submissions = await summary(`
            SELECT
                COUNT(CASE WHEN status = 'pending'
                    THEN 1 END) AS pending,
                COUNT(CASE WHEN status = 'approved'
                    THEN 1 END) AS approved,
                COUNT(CASE WHEN status = 'rejected'
                    THEN 1 END) AS rejected
            FROM newspaper_submissions
        `);

        const books = await summary(`
            SELECT
                COUNT(*) AS total,
                COALESCE(SUM(is_active = 1), 0) AS active,
                COALESCE(SUM(is_active = 0), 0) AS inactive
            FROM books
        `);

        const bookTaxonomy = await summary(`
            SELECT
                (SELECT COUNT(*) FROM categories) AS categories,
                (SELECT COUNT(*) FROM genres) AS genres,
                (SELECT COUNT(*) FROM moods) AS moods
        `);

        return {
            generatedAt: new Date().toISOString(),
            books: {
                ...books,
                ...bookTaxonomy
            },
            users,
            stories,
            publications,
            literary,
            comments,
            reports,
            storyReports,
            memberships,
            plans,
            renewals,
            payments: {
                ...payments,
                ...amounts,
                currency: "INR"
            },
            newspaper,
            submissions
        };
    });
}

module.exports = {
    lockAdmin,
    getDashboard
};
