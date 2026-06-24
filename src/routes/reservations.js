const express = require("express");
const pool = require("../config/db");
const { authenticate } = require("../middleware/auth");
const { LOAN_DAYS, assertCanBorrow, releaseCopy } = require("../lib/borrowing");

const router = express.Router();

// RESERVE a book (only when nothing is available to borrow right now)
router.post("/", authenticate, async (req, res) => {
  const { book_id } = req.body;
  const memberId = req.user.id;
  if (!book_id) return res.status(400).json({ error: "book_id is required" });
  try {
    const available = await pool.query(
      `SELECT 1 FROM copies WHERE book_id = $1 AND status = 'available' LIMIT 1`,
      [book_id],
    );
    if (available.rows.length > 0) {
      return res
        .status(409)
        .json({ error: "Copies are available — just borrow it directly." });
    }

    const result = await pool.query(
      `INSERT INTO reservations (book_id, member_id) VALUES ($1, $2) RETURNING *`,
      [book_id, memberId],
    );

    // queue position = how many pending reservations came before this one
    const pos = await pool.query(
      `SELECT COUNT(*) AS ahead FROM reservations
       WHERE book_id = $1 AND status = 'pending' AND created_at < $2`,
      [book_id, result.rows[0].created_at],
    );
    res
      .status(201)
      .json({
        ...result.rows[0],
        queue_position: Number(pos.rows[0].ahead) + 1,
      });
  } catch (err) {
    if (err.code === "23505") {
      return res
        .status(409)
        .json({
          error: "You already have an active reservation for this book.",
        });
    }
    console.error(err);
    res.status(500).json({ error: "Something went wrong" });
  }
});

// MY reservations
router.get("/me", authenticate, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT r.*, b.title, b.author
       FROM reservations r
       JOIN books b ON b.id = r.book_id
       WHERE r.member_id = $1
       ORDER BY r.created_at DESC`,
      [req.user.id],
    );
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Something went wrong" });
  }
});

// CANCEL a reservation (frees a held copy to the next person if it was ready)
router.delete("/:id", authenticate, async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const r = await client.query(
      `SELECT * FROM reservations WHERE id = $1 FOR UPDATE`,
      [req.params.id],
    );
    const reservation = r.rows[0];
    if (!reservation || reservation.member_id !== req.user.id) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Reservation not found" });
    }
    if (!["pending", "ready"].includes(reservation.status)) {
      await client.query("ROLLBACK");
      return res
        .status(409)
        .json({ error: `Cannot cancel a ${reservation.status} reservation` });
    }

    await client.query(
      `UPDATE reservations SET status = 'cancelled' WHERE id = $1`,
      [reservation.id],
    );
    // If a copy was being held for this person, pass it down the queue
    if (reservation.status === "ready" && reservation.copy_id) {
      await releaseCopy(client, reservation.copy_id, reservation.book_id);
    }
    await client.query("COMMIT");
    res.json({ message: "Reservation cancelled" });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error(err);
    res.status(500).json({ error: "Something went wrong" });
  } finally {
    client.release();
  }
});

// CHECK OUT a ready reservation — turns the held copy into a loan
router.post("/:id/checkout", authenticate, async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const r = await client.query(
      `SELECT * FROM reservations WHERE id = $1 FOR UPDATE`,
      [req.params.id],
    );
    const reservation = r.rows[0];
    if (!reservation || reservation.member_id !== req.user.id) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Reservation not found" });
    }
    if (reservation.status !== "ready") {
      await client.query("ROLLBACK");
      return res
        .status(409)
        .json({ error: "This reservation is not ready for pickup" });
    }

    const problem = await assertCanBorrow(client, req.user.id);
    if (problem) {
      await client.query("ROLLBACK");
      return res.status(403).json({ error: problem });
    }

    const due = new Date();
    due.setDate(due.getDate() + LOAN_DAYS);

    await client.query(`UPDATE copies SET status = 'borrowed' WHERE id = $1`, [
      reservation.copy_id,
    ]);
    const loan = await client.query(
      `INSERT INTO loans (copy_id, member_id, due_date, status)
       VALUES ($1, $2, $3, 'active') RETURNING *`,
      [reservation.copy_id, req.user.id, due],
    );
    await client.query(
      `UPDATE reservations SET status = 'fulfilled' WHERE id = $1`,
      [reservation.id],
    );

    await client.query("COMMIT");
    res.status(201).json(loan.rows[0]);
  } catch (err) {
    await client.query("ROLLBACK");
    console.error(err);
    res.status(500).json({ error: "Something went wrong" });
  } finally {
    client.release();
  }
});

module.exports = router;
