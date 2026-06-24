// All the tunable numbers in ONE place
const LOAN_DAYS = 14;
const FINE_PER_DAY = 1000; // naira per day overdue
const FINE_BLOCK_THRESHOLD = 5000; // owe more than this and borrowing is blocked
const MAX_RENEWALS = 2;
const RESERVATION_HOLD_DAYS = 3; // how long a ready hold is kept

// Returns an error string if the member may NOT borrow, or null if they may.
// Must run inside a transaction (takes the same `client`).
async function assertCanBorrow(client, memberId) {
  const u = await client.query(`SELECT is_active FROM users WHERE id = $1`, [
    memberId,
  ]);
  if (!u.rows[0] || !u.rows[0].is_active) return "Account is inactive";

  const owed = await client.query(
    `SELECT COALESCE(SUM(fine_amount), 0) AS total
     FROM loans
     WHERE member_id = $1 AND fine_amount > 0 AND fine_paid = false`,
    [memberId],
  );
  if (Number(owed.rows[0].total) > FINE_BLOCK_THRESHOLD) {
    return `Outstanding fines of ₦${owed.rows[0].total} exceed the ₦${FINE_BLOCK_THRESHOLD} limit. Please clear them to borrow.`;
  }
  return null;
}

// A copy just became free (return / cancel / expiry). If someone is waiting,
// hold the copy for the oldest pending reservation instead of shelving it.
// Returns the notified member's id, or null if the copy went back on the shelf.
async function releaseCopy(client, copyId, bookId) {
  const next = await client.query(
    `SELECT id, member_id FROM reservations
     WHERE book_id = $1 AND status = 'pending'
     ORDER BY created_at ASC
     LIMIT 1
     FOR UPDATE SKIP LOCKED`,
    [bookId],
  );

  if (next.rows.length === 0) {
    await client.query(`UPDATE copies SET status = 'available' WHERE id = $1`, [
      copyId,
    ]);
    return null;
  }

  const reservation = next.rows[0];
  const expires = new Date();
  expires.setDate(expires.getDate() + RESERVATION_HOLD_DAYS);

  await client.query(`UPDATE copies SET status = 'reserved' WHERE id = $1`, [
    copyId,
  ]);
  await client.query(
    `UPDATE reservations
     SET status = 'ready', copy_id = $1, ready_at = NOW(), expires_at = $2
     WHERE id = $3`,
    [copyId, expires, reservation.id],
  );
  await client.query(
    `INSERT INTO notifications (user_id, type, message)
     VALUES ($1, 'reservation_ready', $2)`,
    [
      reservation.member_id,
      `A book you reserved is ready. Collect it within ${RESERVATION_HOLD_DAYS} days.`,
    ],
  );
  return reservation.member_id;
}

module.exports = {
  LOAN_DAYS,
  FINE_PER_DAY,
  FINE_BLOCK_THRESHOLD,
  MAX_RENEWALS,
  RESERVATION_HOLD_DAYS,
  assertCanBorrow,
  releaseCopy,
};
