const pool = require("../config/db");

const {
    transaction,
    checkIds,
    fail
} = require("./storyBookmarkModel");

const {
    validatePlan
} = require("../validators/membershipValidator");

async function lockAdmin(connection, userId) {
    checkIds(userId);

    const [rows] = await connection.execute(
        `SELECT u.id
         FROM users u
         JOIN roles r ON r.id = u.role_id
         WHERE u.id = ?
           AND r.name = 'admin'
           AND u.status = 'active'
           AND u.email_verified_at IS NOT NULL
         FOR UPDATE`,
        [userId]
    );

    if (!rows.length) {
        fail("MEMBERSHIP_FORBIDDEN");
    }
}

const planFields = `
    CAST(id AS CHAR) AS id,
    name,
    billing_period AS billingPeriod,
    amount_minor AS amountMinor,
    currency,
    benefits,
    is_active AS isActive
`;

async function listPlans(adminId = null) {
    if (adminId !== null) {
        return transaction(async connection => {
            await lockAdmin(connection, adminId);

            const [rows] = await connection.execute(
                `SELECT ${planFields}
                 FROM membership_plans
                 ORDER BY billing_period, id`
            );

            return rows;
        });
    }

    const [rows] = await pool.execute(
        `SELECT ${planFields}
         FROM membership_plans
         WHERE is_active = TRUE
         ORDER BY billing_period, id`
    );

    return rows;
}

async function createPlan(adminId, input) {
    const plan = validatePlan(input);

    return transaction(async connection => {
        await lockAdmin(connection, adminId);

        await connection.execute(
            `INSERT INTO membership_plans (
                name,
                billing_period,
                amount_minor,
                currency,
                benefits,
                is_active
             ) VALUES (?, ?, ?, 'INR', ?, ?)`,
            [
                plan.name,
                plan.billingPeriod,
                plan.amountMinor,
                plan.benefits,
                plan.isActive
            ]
        );

        const [[row]] = await connection.query(
            "SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id"
        );

        return {
            planId: row.id
        };
    });
}

async function updatePlan(adminId, planId, input) {
    checkIds(planId);

    const plan = validatePlan(input);

    return transaction(async connection => {
        await lockAdmin(connection, adminId);

        const [rows] = await connection.execute(
            `SELECT billing_period
             FROM membership_plans
             WHERE id = ?
             FOR UPDATE`,
            [planId]
        );

        if (!rows.length) {
            fail("MEMBERSHIP_PLAN_NOT_FOUND");
        }

        if (
            rows[0].billing_period !==
            plan.billingPeriod
        ) {
            fail("MEMBERSHIP_PLAN_PERIOD_IMMUTABLE");
        }

        await connection.execute(
            `UPDATE membership_plans
             SET name = ?,
                 amount_minor = ?,
                 benefits = ?,
                 is_active = ?
             WHERE id = ?`,
            [
                plan.name,
                plan.amountMinor,
                plan.benefits,
                plan.isActive,
                planId
            ]
        );

        return {
            planId,
            updated: true
        };
    });
}

module.exports = {
    lockAdmin,
    listPlans,
    createPlan,
    updatePlan
};
