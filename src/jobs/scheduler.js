const pool = require("../config/db");
const { releaseCopy } = require("../lib/borrowing");

// Expire 'ready' holds past their pickup deadline; pass the copy down the queue
async function expireHolds() {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const expired = await client.query(
      `SELECT id, copy_id, book_id, member_id FROM reservations
       WHERE status = 'ready' AND expires_at < NOW()
       FOR UPDATE SKIP LOCKED`,
    );
    for (const r of expired.rows) {
      await client.query(
        `UPDATE reservations SET status = 'expired' WHERE id = $1`,
        [r.id],
      );
      await client.query(
        `INSERT INTO notifications (user_id, type, message)
         VALUES ($1, 'reservation_expired', 'Your reservation expired — the book was passed to the next person.')`,
        [r.member_id],
      );
      if (r.copy_id) await releaseCopy(client, r.copy_id, r.book_id);
    }
    await client.query("COMMIT");
    if (expired.rows.length)
      console.log(`Expired ${expired.rows.length} hold(s)`);
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("expireHolds failed:", err);
  } finally {
    client.release();
  }
}

// Notify members whose loans just went overdue (once each)
async function flagOverdue() {
  try {
    const overdue = await pool.query(
      `SELECT l.id, l.member_id, b.title
       FROM loans l
       JOIN copies c ON c.id = l.copy_id
       JOIN books b ON b.id = c.book_id
       WHERE l.status = 'active' AND l.due_date < NOW() AND l.overdue_notified = false`,
    );
    for (const l of overdue.rows) {
      await pool.query(
        `INSERT INTO notifications (user_id, type, message)
         VALUES ($1, 'overdue', $2)`,
        [
          l.member_id,
          `"${l.title}" is overdue. Fines are accruing — please return it.`,
        ],
      );
      await pool.query(
        `UPDATE loans SET overdue_notified = true WHERE id = $1`,
        [l.id],
      );
    }
    if (overdue.rows.length)
      console.log(`Flagged ${overdue.rows.length} overdue loan(s)`);
  } catch (err) {
    console.error("flagOverdue failed:", err);
  }
}

let running = false;
async function tick() {
  if (running) return; // don't let a slow run overlap the next one
  running = true;
  await expireHolds();
  await flagOverdue();
  running = false;
}

function startScheduler() {
  tick(); // run once at startup
  setInterval(tick, 60 * 60 * 1000); // then hourly
}

module.exports = { startScheduler };
