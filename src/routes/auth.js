const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const pool = require("../config/db");
const crypto = require("crypto");
const { sendMail } = require("../lib/mailer");

const router = express.Router();

router.post("/register", async (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password) {
    return res
      .status(400)
      .json({ error: "Name, email and password are required" });
  }
  try {
    const hash = await bcrypt.hash(password, 10);
    const result = await pool.query(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ($1, $2, $3, 'member')
       RETURNING id, name, email, role`,
      [name, email.toLowerCase(), hash],
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    if (err.code === "23505") {
      // Postgres "unique violation"
      return res.status(409).json({ error: "Email already registered" });
    }
    console.error(err);
    res.status(500).json({ error: "Something went wrong" });
  }
});

router.post("/login", async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ error: "Email and password are required" });
  }
  try {
    const result = await pool.query("SELECT * FROM users WHERE email = $1", [
      email.toLowerCase(),
    ]);
    const user = result.rows[0];
    if (!user) return res.status(401).json({ error: "Invalid credentials" });

    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) return res.status(401).json({ error: "Invalid credentials" });

    const token = jwt.sign(
      { id: user.id, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: "7d" },
    );
    res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Something went wrong" });
  }
});
 router.post("/forgetpassword", (req, res) => {
  const { email } = req.body;
  if (!email) {
    return res.status(400).json({ error: "Email is required" });
  }
  // Implementation for forget password logic would go here
  res.json({ message: "Password reset instructions sent to your email" });
});

const RESET_TOKEN_MINUTES = 30;
const FRONTEND_URL = process.env.FRONTEND_URL || "http://localhost:5173";

// STEP 1: request a reset link
router.post("/forgot-password", async (req, res) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ error: "Email is required" });

  // Always reply the same way, whether or not the email exists
  const genericReply = {
    message: "If that email is registered, a reset link has been sent.",
  };

  try {
    const userResult = await pool.query(
      "SELECT id FROM users WHERE email = $1",
      [email.toLowerCase()],
    );
    const user = userResult.rows[0];

    // No user? Still return success — don't leak which emails exist.
    if (!user) return res.json(genericReply);

    // Random token: raw goes in the email, hashed goes in the DB
    const rawToken = crypto.randomBytes(32).toString("hex");
    const tokenHash = crypto
      .createHash("sha256")
      .update(rawToken)
      .digest("hex");
    const expires = new Date(Date.now() + RESET_TOKEN_MINUTES * 60 * 1000);

    // Invalidate any earlier unused tokens for this user, then store the new one
    await pool.query(
      `UPDATE password_resets SET used = true WHERE user_id = $1 AND used = false`,
      [user.id],
    );
    await pool.query(
      `INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES ($1, $2, $3)`,
      [user.id, tokenHash, expires],
    );

    const link = `${FRONTEND_URL}/reset-password?token=${rawToken}`;
    await sendMail({
      to: email,
      subject: "Reset your library password",
      text: `Click to reset your password (valid for ${RESET_TOKEN_MINUTES} minutes):\n\n${link}\n\nIf you didn't request this, ignore this email.`,
    });

    res.json(genericReply);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Something went wrong" });
  }
});

// STEP 2: submit the new password with the token
router.post("/reset-password", async (req, res) => {
  const { token, password } = req.body;
  if (!token || !password) {
    return res
      .status(400)
      .json({ error: "Token and new password are required" });
  }
  if (password.length < 8) {
    return res
      .status(400)
      .json({ error: "Password must be at least 8 characters" });
  }

  try {
    // Hash the incoming raw token and look for a matching, unused, unexpired row
    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
    const resetResult = await pool.query(
      `SELECT * FROM password_resets
       WHERE token_hash = $1 AND used = false AND expires_at > NOW()`,
      [tokenHash],
    );
    const reset = resetResult.rows[0];
    if (!reset) {
      return res
        .status(400)
        .json({ error: "This reset link is invalid or has expired" });
    }

    const newHash = await bcrypt.hash(password, 10);

    // Update the password and burn the token in one go
    await pool.query(`UPDATE users SET password_hash = $1 WHERE id = $2`, [
      newHash,
      reset.user_id,
    ]);
    await pool.query(`UPDATE password_resets SET used = true WHERE id = $1`, [
      reset.id,
    ]);

    res.json({ message: "Password reset successful. You can now sign in." });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Something went wrong" });
  }
});
module.exports = router;
