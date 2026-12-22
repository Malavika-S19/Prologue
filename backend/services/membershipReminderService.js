const pool = require("../config/db");

const {
    transaction
} = require("../models/storyBookmarkModel");

const {
    insertNotification
} = require("../models/notificationModel");

const REMINDER_DAYS = 7;
const BATCH_SIZE = 100;

async function processMembership(userId) {
    return transaction(async connection => {
        const [users] = await connection.execute(
            `SELECT id
             FROM users
             WHERE id = ?
             AND status = 'active'
             AND email_verified_at IS NOT NULL
             FOR UPDATE`,
            [userId]
        );

        if (!users.length) return null;

        const [memberships] = await connection.execute(
            `SELECT
                CAST(id AS CHAR) AS membershipId,
                status,
                DATE_FORMAT(
                    expires_at,
                    '%Y%m%d%H%i%s'
                ) AS expiryKey,
                CASE
                    WHEN expires_at <= UTC_TIMESTAMP()
                    THEN 'expired'
                    WHEN expires_at <= DATE_ADD(
                        UTC_TIMESTAMP(),
                        INTERVAL 7 DAY
                    )
                    THEN 'renewal'
                    ELSE 'none'
                END AS reminderType
             FROM memberships
             WHERE user_id = ?
             AND status IN ('active', 'expired')
             AND expires_at IS NOT NULL
             FOR UPDATE`,
            [userId]
        );

        if (!memberships.length) return null;

        const membership = memberships[0];

        if (membership.reminderType === "none") {
            return null;
        }

        const expired =
            membership.reminderType === "expired";

        if (!expired && membership.status !== "active") {
            return null;
        }

        const type = expired
            ? "membership_expiry"
            : "membership_renewal";

        return insertNotification(connection, {
            userId,
            type,
            title: expired
                ? "Membership expired"
                : "Membership renewal reminder",
            message: expired
                ? "Your Prologue membership has expired. Renew your membership to continue."
                : "Your Prologue membership will expire within seven days. You can renew it from your membership page.",
            referenceId: membership.membershipId,
            deduplicationKey: [
                type,
                membership.membershipId,
                membership.expiryKey
            ].join(":")
        });
    });
}

async function runMembershipReminders() {
    let lastId = "0";
    let processed = 0;
    let matched = 0;

    while (true) {
        const [rows] = await pool.execute(
            `SELECT
                CAST(m.id AS CHAR) AS membershipId,
                CAST(m.user_id AS CHAR) AS userId
             FROM memberships m
             INNER JOIN users u
                ON u.id = m.user_id
             WHERE m.id > ?
             AND m.status IN ('active', 'expired')
             AND m.expires_at IS NOT NULL
             AND m.expires_at <= DATE_ADD(
                 UTC_TIMESTAMP(),
                 INTERVAL 7 DAY
             )
             AND u.status = 'active'
             AND u.email_verified_at IS NOT NULL
             ORDER BY m.id
             LIMIT ?`,
            [lastId, BATCH_SIZE]
        );

        if (!rows.length) break;

        for (const row of rows) {
            const result = await processMembership(
                row.userId
            );

            processed++;

            if (result) matched++;

            lastId = row.membershipId;
        }

        if (rows.length < BATCH_SIZE) break;
    }

    return {
        processed,
        matched
    };
}

module.exports = {
    REMINDER_DAYS,
    runMembershipReminders
};
