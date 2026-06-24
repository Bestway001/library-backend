const express = require("express");
const pool = require("../config/db");
const { authenticate } = require("../middleware/auth");

const router = express.Router();

router.get("/", authenticate, async (req, res) => {
  const result = await pool.query(
    `SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
    [req.user.id],
  );
  const unread = result.rows.filter((n) => !n.is_read).length;
  res.json({ unread, notifications: result.rows });
});

router.put("/:id/read", authenticate, async (req, res) => {
  const result = await pool.query(
    `UPDATE notifications SET is_read = true WHERE id = $1 AND user_id = $2 RETURNING *`,
    [req.params.id, req.user.id],
  );
  if (result.rows.length === 0)
    return res.status(404).json({ error: "Notification not found" });
  res.json(result.rows[0]);
});

module.exports = router;
