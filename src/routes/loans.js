const express = require('express');
const pool = require('../config/db');
// const { authenticate } = require('../middleware/auth');
const {
  LOAN_DAYS, FINE_PER_DAY, MAX_RENEWALS,
  assertCanBorrow, releaseCopy,
} = require('../lib/borrowing');
const { authenticate, authorize } = require("../middleware/auth");

const router = express.Router();

// BORROW — picks any available copy, after checking eligibility
router.post('/', authenticate, async (req, res) => {
  const { book_id } = req.body;
  const memberId = req.user.id;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const problem = await assertCanBorrow(client, memberId);
    if (problem) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: problem });
    }

    const copyResult = await client.query(
      `SELECT id FROM copies
       WHERE book_id = $1 AND status = 'available'
       LIMIT 1
       FOR UPDATE SKIP LOCKED`,
      [book_id]
    );
    if (copyResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'No copies available' });
    }
    const copyId = copyResult.rows[0].id;

    await client.query(`UPDATE copies SET status = 'borrowed' WHERE id = $1`, [copyId]);

    const due = new Date();
    due.setDate(due.getDate() + LOAN_DAYS);

    const loan = await client.query(
      `INSERT INTO loans (copy_id, member_id, due_date, status)
       VALUES ($1, $2, $3, 'active') RETURNING *`,
      [copyId, memberId, due]
    );

    await client.query('COMMIT');
    res.status(201).json(loan.rows[0]);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(500).json({ error: 'Something went wrong' });
  } finally {
    client.release();
  }
});

// RETURN — calculates fine, then releases the copy through the queue
router.put('/:id/return', authenticate, async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const loanResult = await client.query(
      `SELECT l.*, c.book_id
       FROM loans l
       JOIN copies c ON c.id = l.copy_id
       WHERE l.id = $1 AND l.status = 'active'
       FOR UPDATE OF l`,
      [req.params.id]
    );
    const loan = loanResult.rows[0];
    if (!loan) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Active loan not found' });
    }

    let fine = 0;
    const now = new Date();
    const due = new Date(loan.due_date);
    if (now > due) {
      const daysLate = Math.ceil((now - due) / (1000 * 60 * 60 * 24));
      fine = daysLate * FINE_PER_DAY;
    }

    await client.query(
      `UPDATE loans SET status = 'returned', return_date = NOW(), fine_amount = $1 WHERE id = $2`,
      [fine, loan.id]
    );
    await releaseCopy(client, loan.copy_id, loan.book_id);

    await client.query('COMMIT');
    res.json({ message: 'Book returned', fine_amount: fine });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(500).json({ error: 'Something went wrong' });
  } finally {
    client.release();
  }
});

// RENEW — extends due date, unless someone is waiting or limit hit
router.put('/:id/renew', authenticate, async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const loanResult = await client.query(
      `SELECT l.*, c.book_id
       FROM loans l
       JOIN copies c ON c.id = l.copy_id
       WHERE l.id = $1 AND l.member_id = $2 AND l.status = 'active'
       FOR UPDATE OF l`,
      [req.params.id, req.user.id]
    );
    const loan = loanResult.rows[0];
    if (!loan) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Active loan not found' });
    }
    if (loan.renewals >= MAX_RENEWALS) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: `Renewal limit (${MAX_RENEWALS}) reached` });
    }

    const waiting = await client.query(
      `SELECT 1 FROM reservations
       WHERE book_id = $1 AND status = 'pending' LIMIT 1`,
      [loan.book_id]
    );
    if (waiting.rows.length > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Cannot renew — another member is waiting for this book' });
    }

    const newDue = new Date();
    newDue.setDate(newDue.getDate() + LOAN_DAYS);
    const updated = await client.query(
      `UPDATE loans SET due_date = $1, renewals = renewals + 1 WHERE id = $2 RETURNING *`,
      [newDue, loan.id]
    );
    await client.query('COMMIT');
    res.json(updated.rows[0]);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(500).json({ error: 'Something went wrong' });
  } finally {
    client.release();
  }
});

// MY borrowing history
router.get('/me', authenticate, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT l.*, b.title, b.author
       FROM loans l
       JOIN copies c ON c.id = l.copy_id
       JOIN books b ON b.id = c.book_id
       WHERE l.member_id = $1
       ORDER BY l.issue_date DESC`,
      [req.user.id]
    );
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Something went wrong' });
  }
});
// STAFF: waive a fine on a loan
router.put('/:id/waive', authenticate, authorize('admin', 'librarian'), async (req, res) => {
  const result = await pool.query(
    `UPDATE loans SET fine_amount = 0, fine_paid = true
     WHERE id = $1 AND fine_amount > 0 RETURNING id`,
    [req.params.id]
  );
  if (result.rows.length === 0) return res.status(404).json({ error: 'No fine to waive on this loan' });
  res.json({ message: 'Fine waived' });
});

module.exports = router;