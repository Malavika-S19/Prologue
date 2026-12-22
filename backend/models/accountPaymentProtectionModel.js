async function hasPendingPayment(connection, userId) {
    const [memberships] = await connection.execute(
        `SELECT CAST(id AS CHAR) AS id
         FROM memberships
         WHERE user_id = CAST(? AS UNSIGNED)
         FOR UPDATE`,
        [userId]
    );

    if (!memberships.length) {
        return false;
    }

    const [payments] = await connection.execute(
        `SELECT id
         FROM payment_transactions
         WHERE membership_id = CAST(? AS UNSIGNED)
         AND status IN ('creating', 'created')
         LIMIT 1 FOR UPDATE`,
        [memberships[0].id]
    );

    return payments.length > 0;
}

module.exports = { hasPendingPayment };
