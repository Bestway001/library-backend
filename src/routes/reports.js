const express = require("express");
const pool = require("../config/db");
const { authenticate, authorize } = require("../middleware/auth");

const router = express.Router();
router.use(authenticate, authorize("admin", "librarian")); // applies to every route below

// Headline numbers
router.get("/overview", async (req, res) => {
  const result = await pool.query(`
    SELECT
      (SELECT COUNT(*) FROM books)  AS total_books,
      (SELECT COUNT(*) FROM copies) AS total_copies,
      (SELECT COUNT(*) FROM users WHERE role = 'member') AS total_members,
      (SELECT COUNT(*) FROM loans WHERE status = 'active') AS active_loans,
      (SELECT COUNT(*) FROM loans WHERE status = 'active' AND due_date < NOW()) AS overdue_loans,
      (SELECT COALESCE(SUM(fine_amount),0) FROM loans WHERE fine_paid = false AND fine_amount > 0) AS unpaid_fines
  `);
  res.json(result.rows[0]);
});

// Most borrowed books
router.get("/popular-books", async (req, res) => {
  const result = await pool.query(`
    SELECT b.id, b.title, b.author, COUNT(l.id) AS times_borrowed
    FROM loans l
    JOIN copies c ON c.id = l.copy_id
    JOIN books b ON b.id = c.book_id
    GROUP BY b.id
    ORDER BY times_borrowed DESC
    LIMIT 10
  `);
  res.json(result.rows);
});

// Everything currently overdue
router.get("/overdue", async (req, res) => {
  const result = await pool.query(`
    SELECT l.id, l.due_date, u.name AS member, u.email, b.title
    FROM loans l
    JOIN users u ON u.id = l.member_id
    JOIN copies c ON c.id = l.copy_id
    JOIN books b ON b.id = c.book_id
    WHERE l.status = 'active' AND l.due_date < NOW()
    ORDER BY l.due_date ASC
  `);
  res.json(result.rows);
});

// Daily checkout counts for the last 30 days (line chart)
router.get('/trends', async (req, res) => {
  const result = await pool.query(`
    SELECT to_char(d.day, 'YYYY-MM-DD') AS date,
           COUNT(l.id) AS checkouts
    FROM generate_series(CURRENT_DATE - INTERVAL '29 days', CURRENT_DATE, INTERVAL '1 day') AS d(day)
    LEFT JOIN loans l ON l.issue_date::date = d.day
    GROUP BY d.day
    ORDER BY d.day
  `);
  res.json(result.rows.map(r => ({ date: r.date, checkouts: Number(r.checkouts) })));
});

// Honest "recent activity" feed — real loans, returns, and signups
router.get('/recent-activity', async (req, res) => {
  const result = await pool.query(`
    (SELECT 'borrow' AS kind, l.issue_date AS at, u.name AS who, b.title AS what, NULL::numeric AS amount
     FROM loans l JOIN users u ON u.id = l.member_id
     JOIN copies c ON c.id = l.copy_id JOIN books b ON b.id = c.book_id
     ORDER BY l.issue_date DESC LIMIT 10)
    UNION ALL
    (SELECT 'return' AS kind, l.return_date AS at, u.name AS who, b.title AS what, l.fine_amount AS amount
     FROM loans l JOIN users u ON u.id = l.member_id
     JOIN copies c ON c.id = l.copy_id JOIN books b ON b.id = c.book_id
     WHERE l.return_date IS NOT NULL
     ORDER BY l.return_date DESC LIMIT 10)
    UNION ALL
    (SELECT 'signup' AS kind, created_at AS at, name AS who, NULL AS what, NULL::numeric AS amount
     FROM users ORDER BY created_at DESC LIMIT 10)
    ORDER BY at DESC NULLS LAST
    LIMIT 15
  `);
  res.json(result.rows);
});

module.exports = router;
