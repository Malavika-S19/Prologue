"use strict";

const pool = require("../config/db");

const {
    DAILY_CREDIT_LIMIT,
    AICreditError,
    getCreditCost,
    getUsageDate,
    assertCanReserve,
    validateRequestIdentity
} = require("../services/ai/aiCreditRules");

const RESERVATION_TIMEOUT_SECONDS = 300;
const MAX_UNSIGNED_BIGINT = 18446744073709551615n;

function validateUserId(userId) {
    if (
        typeof userId !== "string" ||
        !/^[1-9][0-9]{0,19}$/.test(userId) ||
        BigInt(userId) > MAX_UNSIGNED_BIGINT
    ) {
        throw new AICreditError("INVALID_USER_ID");
    }

    return userId;
}

async function recoverExpiredReservations(
    connection,
    userId
) {
    const [expired] = await connection.execute(`
        SELECT
            CAST(id AS CHAR) AS id,
            CAST(daily_usage_id AS CHAR) AS daily_usage_id,
            DATE_FORMAT(
                usage_date, '%Y-%m-%d'
            ) AS usage_date,
            operation,
            credit_cost
        FROM ai_generation_requests
        WHERE user_id = CAST(? AS UNSIGNED)
          AND status IN ('reserved', 'processing')
          AND credit_status = 'reserved'
          AND reservation_expires_at <= UTC_TIMESTAMP()
        ORDER BY id
        FOR UPDATE
    `, [userId]);

    for (const request of expired) {
        if (
            request.credit_cost !==
            getCreditCost(request.operation)
        ) {
            throw new AICreditError(
                "INVALID_CREDIT_COST"
            );
        }

        const [refunded] = await connection.execute(`
            UPDATE ai_daily_usage
            SET reserved_credits =
                reserved_credits - ?
            WHERE id = CAST(? AS UNSIGNED)
              AND user_id = CAST(? AS UNSIGNED)
              AND usage_date = ?
              AND reserved_credits >= ?
        `, [
            request.credit_cost,
            request.daily_usage_id,
            userId,
            request.usage_date,
            request.credit_cost
        ]);

        if (refunded.affectedRows !== 1) {
            throw new AICreditError(
                "AI_CREDIT_RELEASE_FAILED"
            );
        }

        const [settled] = await connection.execute(`
            UPDATE ai_generation_requests
            SET status = 'failed',
                credit_status = 'released',
                failure_code = 'RESERVATION_EXPIRED',
                completed_at = UTC_TIMESTAMP()
            WHERE id = CAST(? AS UNSIGNED)
              AND user_id = CAST(? AS UNSIGNED)
              AND status IN ('reserved', 'processing')
              AND credit_status = 'reserved'
              AND reservation_expires_at <= UTC_TIMESTAMP()
        `, [request.id, userId]);

        if (settled.affectedRows !== 1) {
            throw new AICreditError(
                "AI_REQUEST_SETTLEMENT_FAILED"
            );
        }
    }

    return expired.length;
}

async function reserveCreditsOnce({
    userId,
    operation,
    idempotencyKey,
    requestHash
}) {
    validateUserId(userId);
    getCreditCost(operation);
    validateRequestIdentity(idempotencyKey, requestHash);

    const connection = await pool.getConnection();
    let transactionStarted = false;
    let discardConnection = false;

    try {
        await connection.query(
            "SET SESSION time_zone = '+00:00'"
        );

        await connection.query(
            "SET TRANSACTION ISOLATION LEVEL READ COMMITTED"
        );

        await connection.beginTransaction();
        transactionStarted = true;

        // Lock the user before accessing credit records.
        const [users] = await connection.execute(`
            SELECT id, status, email_verified_at
            FROM users
            WHERE id = CAST(? AS UNSIGNED)
            FOR UPDATE
        `, [userId]);

        if (
            users.length !== 1 ||
            users[0].status !== "active" ||
            !users[0].email_verified_at
        ) {
            throw new AICreditError("AI_USER_INELIGIBLE");
        }

        await recoverExpiredReservations(
            connection,
            userId
        );

        // Check existing request before checking daily limits.
        const [existing] = await connection.execute(`
            SELECT
                CAST(id AS CHAR) AS id,
                DATE_FORMAT(usage_date, '%Y-%m-%d') AS usage_date,
                request_hash,
                operation,
                credit_cost,
                status,
                credit_status,
                CAST(story_id AS CHAR) AS story_id,
                CAST(result_chapter_id AS CHAR) AS result_chapter_id,
                failure_code
            FROM ai_generation_requests
            WHERE user_id = CAST(? AS UNSIGNED)
              AND idempotency_key = ?
            FOR UPDATE
        `, [userId, idempotencyKey]);

        if (existing.length > 0) {
            const request = existing[0];

            if (
                request.request_hash !== requestHash ||
                request.operation !== operation
            ) {
                throw new AICreditError(
                    "AI_IDEMPOTENCY_CONFLICT"
                );
            }

            await connection.commit();
            transactionStarted = false;

            return {
                created: false,
                requestId: request.id,
                usageDate: request.usage_date,
                operation: request.operation,
                creditCost: request.credit_cost,
                status: request.status,
                creditStatus: request.credit_status,
                storyId: request.story_id,
                resultChapterId: request.result_chapter_id,
                failureCode: request.failure_code
            };
        }

        // Search all usage dates, not just today's date.
        const [active] = await connection.execute(`
            SELECT id
            FROM ai_generation_requests
            WHERE user_id = CAST(? AS UNSIGNED)
              AND status IN ('reserved', 'processing')
            LIMIT 1
            FOR UPDATE
        `, [userId]);

        if (active.length > 0) {
            throw new AICreditError(
                "AI_GENERATION_IN_PROGRESS"
            );
        }

        // Use the database clock after acquiring the lock.
        const [clock] = await connection.query(`
            SELECT UTC_TIMESTAMP() AS db_utc_now
        `);

        const now = clock[0].db_utc_now;
        const usageDate = getUsageDate(now);

        // Create today's credit record if necessary.
        await connection.execute(`
            INSERT INTO ai_daily_usage (
                user_id,
                usage_date,
                credit_limit
            )
            VALUES (?, ?, ?)
            ON DUPLICATE KEY UPDATE id = id
        `, [
            userId,
            usageDate,
            DAILY_CREDIT_LIMIT
        ]);

        const [dailyRows] = await connection.execute(`
            SELECT
                CAST(id AS CHAR) AS id,
                credit_limit,
                used_credits,
                reserved_credits
            FROM ai_daily_usage
            WHERE user_id = CAST(? AS UNSIGNED)
              AND usage_date = ?
            FOR UPDATE
        `, [userId, usageDate]);

        if (dailyRows.length !== 1) {
            throw new AICreditError(
                "AI_DAILY_USAGE_NOT_FOUND"
            );
        }

        const usage = dailyRows[0];

        const reservation = assertCanReserve(
            usage,
            operation,
            false
        );

        // Conditional update provides additional protection.
        const [updated] = await connection.execute(`
            UPDATE ai_daily_usage
            SET reserved_credits = reserved_credits + ?
            WHERE id = CAST(? AS UNSIGNED)
              AND user_id = CAST(? AS UNSIGNED)
              AND usage_date = ?
              AND used_credits + reserved_credits + ?
                  <= credit_limit
        `, [
            reservation.creditCost,
            usage.id,
            userId,
            usageDate,
            reservation.creditCost
        ]);

        if (updated.affectedRows !== 1) {
            throw new AICreditError(
                "INSUFFICIENT_AI_CREDITS"
            );
        }

        const expiresAt = new Date(
            now.getTime() +
            RESERVATION_TIMEOUT_SECONDS * 1000
        );

        await connection.execute(`
            INSERT INTO ai_generation_requests (
                user_id,
                daily_usage_id,
                usage_date,
                idempotency_key,
                request_hash,
                operation,
                credit_cost,
                status,
                credit_status,
                reserved_at,
                reservation_expires_at
            )
            VALUES (
                ?, ?, ?, ?, ?, ?, ?,
                'reserved', 'reserved', ?, ?
            )
        `, [
            userId,
            usage.id,
            usageDate,
            idempotencyKey,
            requestHash,
            operation,
            reservation.creditCost,
            now,
            expiresAt
        ]);

        // Retrieve the ID as a string to preserve BIGINT precision.
        const [requests] = await connection.execute(`
            SELECT CAST(id AS CHAR) AS id
            FROM ai_generation_requests
            WHERE user_id = CAST(? AS UNSIGNED)
              AND idempotency_key = ?
        `, [userId, idempotencyKey]);

        if (requests.length !== 1) {
            throw new AICreditError(
                "AI_REQUEST_CREATION_FAILED"
            );
        }

        await connection.commit();
        transactionStarted = false;

        return {
            created: true,
            requestId: requests[0].id,
            usageDate,
            operation,
            creditCost: reservation.creditCost,
            availableCredits: reservation.availableAfter,
            status: "reserved",
            creditStatus: "reserved",
            expiresAt: expiresAt.toISOString()
        };

    } catch (error) {
        if (transactionStarted) {
            try {
                await connection.rollback();
            } catch {
                discardConnection = true;
                connection.destroy();
            }
        }

        throw error;

    } finally {
        if (!discardConnection) {
            connection.release();
        }
    }
}

const MAX_RESERVATION_ATTEMPTS = 3;

async function reserveCredits(input) {
    for (
        let attempt = 1;
        attempt <= MAX_RESERVATION_ATTEMPTS;
        attempt++
    ) {
        try {
            return await reserveCreditsOnce(input);

        } catch (error) {
            const isDeadlock =
                error.code === "ER_LOCK_DEADLOCK" &&
                error.errno === 1213;

            if (
                !isDeadlock ||
                attempt === MAX_RESERVATION_ATTEMPTS
            ) {
                throw error;
            }

            // Retry only after the failed transaction
            // has rolled back and released its connection.
            const delay =
                25 * attempt +
                Math.floor(Math.random() * 25);

            await new Promise(
                resolve => setTimeout(resolve, delay)
            );
        }
    }
}

module.exports = {
    RESERVATION_TIMEOUT_SECONDS,
    validateUserId,
    reserveCredits
};



