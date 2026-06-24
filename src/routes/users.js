const express = require("express");
const pool = require("../config/db");
const { authenticate, authorize } = require("../middleware/auth");
const bcrypt = require("bcryptjs");
const crypto = require("crypto");

const router = express.Router();

// My profile
router.get("/me", authenticate, async (req, res) => {
  const result = await pool.query(
    `SELECT id, name, email, role, is_active, created_at FROM users WHERE id = $1`,
    [req.user.id],
  );
  res.json(result.rows[0]);
});

// Update my profile (name only for now)
router.put("/me", authenticate, async (req, res) => {
  const { name } = req.body;
  if (!name) return res.status(400).json({ error: "Name is required" });
  const result = await pool.query(
    `UPDATE users SET name = $1 WHERE id = $2 RETURNING id, name, email, role`,
    [name, req.user.id],
  );
  res.json(result.rows[0]);
});

// ADMIN/LIBRARIAN: list users with loan counts + outstanding fines
router.get('/', authenticate, authorize('admin', 'librarian'), async (req, res) => {
  const result = await pool.query(`
    SELECT u.id, u.name, u.email, u.role, u.is_active, u.created_at,
      (SELECT COUNT(*) FROM loans l WHERE l.member_id = u.id) AS total_loans,
      (SELECT COUNT(*) FROM loans l WHERE l.member_id = u.id AND l.status = 'active') AS active_loans,
      (SELECT COALESCE(SUM(fine_amount),0) FROM loans l
         WHERE l.member_id = u.id AND l.fine_paid = false AND l.fine_amount > 0) AS outstanding_fines
    FROM users u
    ORDER BY u.created_at DESC
  `);
  res.json(result.rows);
});

// ADMIN: change a user's role
router.put("/:id/role", authenticate, authorize("admin"), async (req, res) => {
  const { role } = req.body;
  if (!["admin", "librarian", "member"].includes(role)) {
    return res.status(400).json({ error: "Invalid role" });
  }
  const result = await pool.query(
    `UPDATE users SET role = $1 WHERE id = $2 RETURNING id, name, email, role`,
    [role, req.params.id],
  );
  if (result.rows.length === 0)
    return res.status(404).json({ error: "User not found" });
  res.json(result.rows[0]);
});

// ADMIN: activate / deactivate
router.put(
  "/:id/status",
  authenticate,
  authorize("admin"),
  async (req, res) => {
    const { is_active } = req.body;
    if (typeof is_active !== "boolean") {
      return res.status(400).json({ error: "is_active must be true or false" });
    }
    const result = await pool.query(
      `UPDATE users SET is_active = $1 WHERE id = $2 RETURNING id, name, email, is_active`,
      [is_active, req.params.id],
    );
    if (result.rows.length === 0)
      return res.status(404).json({ error: "User not found" });
    res.json(result.rows[0]);
  },
);
// STAFF: generate a temporary password for a user (desk-side reset)
router.post('/:id/force-reset', authenticate, authorize('admin', 'librarian'), async (req, res) => {
  const temp = 'Lib-' + crypto.randomBytes(3).toString('hex'); // e.g. Lib-9f3a2c
  const hash = await bcrypt.hash(temp, 10);
  const result = await pool.query(
    `UPDATE users SET password_hash = $1 WHERE id = $2 RETURNING id, name`,
    [hash, req.params.id]
  );
  if (result.rows.length === 0) return res.status(404).json({ error: 'User not found' });
  // Returned once so the librarian can read it to the patron. Not stored anywhere.
  res.json({ message: 'Temporary password set', temporary_password: temp });
});

module.exports = router;
