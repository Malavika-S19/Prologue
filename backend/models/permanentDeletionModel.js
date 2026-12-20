const pool = require("../config/db");

async function getEligibleAccounts(limit = 25) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
        throw new Error("Invalid deletion batch limit.");
    }

    const [rows] = await pool.execute(
        `SELECT
            users.id AS user_id,
            deletion.id AS deletion_request_id,
            deletion.delete_after,
            profiles.profile_picture_public_id
         FROM users
         INNER JOIN roles
            ON users.role_id = roles.id
         INNER JOIN account_deletion_requests AS deletion
            ON deletion.user_id = users.id
         LEFT JOIN profiles
            ON profiles.user_id = users.id
         WHERE users.status = 'deactivated'
         AND users.email_verified_at IS NOT NULL
         AND roles.name = 'user'
         AND deletion.verified_at IS NOT NULL
         AND deletion.scheduled_at IS NOT NULL
         AND deletion.cancelled_at IS NULL
         AND deletion.invalidated_at IS NULL
         AND deletion.delete_after <= UTC_TIMESTAMP()
         AND (
             SELECT COUNT(*)
             FROM account_deletion_requests AS pending
             WHERE pending.user_id = users.id
             AND pending.scheduled_at IS NOT NULL
             AND pending.cancelled_at IS NULL
         ) = 1
         ORDER BY deletion.delete_after ASC, deletion.id ASC
         LIMIT ?`,
        [limit]
    );

    return rows;
}

module.exports = {
    getEligibleAccounts
};
