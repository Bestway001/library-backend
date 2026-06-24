const express = require("express");
const crypto = require("crypto");
const pool = require("../config/db");
const { authenticate } = require("../middleware/auth");

const router = express.Router();
const PAYSTACK = "https://api.paystack.co";

// MY unpaid fines
router.get("/me", authenticate, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT l.id AS loan_id, l.fine_amount, b.title
       FROM loans l
       JOIN copies c ON c.id = l.copy_id
       JOIN books b ON b.id = c.book_id
       WHERE l.member_id = $1 AND l.fine_amount > 0 AND l.fine_paid = false
       ORDER BY l.return_date DESC`,
      [req.user.id],
    );
    const total = result.rows.reduce(
      (sum, r) => sum + Number(r.fine_amount),
      0,
    );
    res.json({ total, fines: result.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Something went wrong" });
  }
});

// START a payment for one fine -> returns a Paystack checkout URL
router.post("/:loanId/pay/init", authenticate, async (req, res) => {
  try {
    const loanResult = await pool.query(
      `SELECT l.*, u.email
       FROM loans l JOIN users u ON u.id = l.member_id
       WHERE l.id = $1 AND l.member_id = $2 AND l.fine_amount > 0 AND l.fine_paid = false`,
      [req.params.loanId, req.user.id],
    );
    const loan = loanResult.rows[0];
    if (!loan)
      return res.status(404).json({ error: "No unpaid fine for this loan" });

    const reference = `lib-${loan.id}-${crypto.randomUUID()}`;

    const psRes = await fetch(`${PAYSTACK}/transaction/initialize`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        email: loan.email,
        amount: Math.round(Number(loan.fine_amount) * 100), // Paystack works in kobo
        reference,
      }),
    });
    const data = await psRes.json();
    if (!data.status)
      return res
        .status(502)
        .json({ error: "Payment provider error", detail: data.message });

    await pool.query(`UPDATE loans SET payment_reference = $1 WHERE id = $2`, [
      reference,
      loan.id,
    ]);
    res.json({ authorization_url: data.data.authorization_url, reference });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Something went wrong" });
  }
});

// VERIFY a payment after the member returns from Paystack
router.get("/verify/:reference", authenticate, async (req, res) => {
  try {
    const psRes = await fetch(
      `${PAYSTACK}/transaction/verify/${req.params.reference}`,
      {
        headers: { Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}` },
      },
    );
    const data = await psRes.json();
    if (!data.status || data.data.status !== "success") {
      return res
        .status(402)
        .json({ error: "Payment not successful", status: data.data?.status });
    }

    // Mark paid only if this reference belongs to this member and amount matches
    const result = await pool.query(
      `UPDATE loans
       SET fine_paid = true
       WHERE payment_reference = $1
         AND member_id = $2
         AND fine_paid = false
         AND ROUND(fine_amount * 100) = $3
       RETURNING id, fine_amount`,
      [req.params.reference, req.user.id, data.data.amount],
    );
    if (result.rows.length === 0) {
      return res
        .status(409)
        .json({ error: "Could not match this payment to an unpaid fine" });
    }
    res.json({ message: "Fine paid", loan: result.rows[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Something went wrong" });
  }
});

module.exports = router;
