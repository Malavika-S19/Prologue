const {
    transaction,
    checkIds,
    fail
} = require("./storyBookmarkModel");

const {
    validateRegistration
} = require("../validators/membershipValidator");

async function lockVerifiedUser(connection, userId) {
    checkIds(userId);

    const [rows] = await connection.execute(
        `SELECT
            CAST(id AS CHAR) AS id,
            full_name AS fullName,
            email
         FROM users
         WHERE id = CAST(? AS UNSIGNED)
           AND status = 'active'
           AND email_verified_at IS NOT NULL
         FOR UPDATE`,
        [userId]
    );

    if (!rows.length) {
        fail("MEMBERSHIP_FORBIDDEN");
    }

    return rows[0];
}

function checkTerms(version) {
    const current = process.env.MEMBERSHIP_TERMS_VERSION;

    if (!current || !current.trim()) {
        fail("MEMBERSHIP_TERMS_NOT_CONFIGURED");
    }

    if (version !== current) {
        fail("MEMBERSHIP_TERMS_OUTDATED");
    }
}

async function registerMembership(userId, input) {
    const data = validateRegistration(input);

    checkTerms(data.termsVersion);

    return transaction(async connection => {
        await lockVerifiedUser(connection, userId);

        const [existing] = await connection.execute(
            `SELECT id
             FROM memberships
             WHERE user_id = CAST(? AS UNSIGNED)
             FOR UPDATE`,
            [userId]
        );

        if (existing.length) {
            fail("MEMBERSHIP_ALREADY_REGISTERED");
        }

        await connection.execute(
            `INSERT INTO memberships (
                user_id,
                register_number,
                department,
                terms_version,
                terms_accepted_at,
                status
             ) VALUES (
                ?, ?, ?, ?, UTC_TIMESTAMP(), 'pending'
             )`,
            [
                userId,
                data.registerNumber,
                data.department,
                data.termsVersion
            ]
        );

        const [[membership]] = await connection.query(
            "SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id"
        );

        await connection.execute(
            `DELETE FROM user_preferences
             WHERE user_id = CAST(? AS UNSIGNED)`,
            [userId]
        );

        for (const interest of data.interests) {
            await connection.execute(
                `INSERT INTO user_preferences (
                    user_id, interest
                 ) VALUES (?, ?)`,
                [userId, interest]
            );
        }

        return {
            membershipId: membership.id,
            status: "pending",
            paymentRequired: true
        };
    });
}

async function getMembership(userId) {
    return transaction(async connection => {
        const user = await lockVerifiedUser(
            connection,
            userId
        );

        const [rows] = await connection.execute(
            `SELECT
                CAST(m.id AS CHAR) AS membershipId,
                CAST(m.plan_id AS CHAR) AS planId,
                m.register_number AS registerNumber,
                m.department,
                m.terms_version AS termsVersion,
                m.terms_accepted_at AS termsAcceptedAt,
                CASE
                    WHEN m.status = 'active'
                     AND m.expires_at <= UTC_TIMESTAMP()
                    THEN 'expired'
                    ELSE m.status
                END AS status,
                m.joined_at AS joinedAt,
                m.start_at AS startAt,
                m.expires_at AS expiresAt,
                p.name AS planName,
                p.billing_period AS billingPeriod
             FROM memberships m
             LEFT JOIN membership_plans p
                ON p.id = m.plan_id
             WHERE m.user_id = CAST(? AS UNSIGNED)`,
            [userId]
        );

        const [preferences] = await connection.execute(
            `SELECT interest
             FROM user_preferences
             WHERE user_id = CAST(? AS UNSIGNED)
             ORDER BY interest`,
            [userId]
        );

        return {
            fullName: user.fullName,
            email: user.email,
            interests: preferences.map(
                row => row.interest
            ),
            membership: rows[0] || null
        };
    });
}

module.exports = {
    lockVerifiedUser,
    registerMembership,
    getMembership
};
