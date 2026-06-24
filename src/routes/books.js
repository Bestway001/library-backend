const express = require("express");
const pool = require("../config/db");
const { authenticate, authorize } = require("../middleware/auth");

const router = express.Router();

// PUBLIC: list with search + pagination
router.get("/", async (req, res) => {
  const search = req.query.search || "";
  const page = parseInt(req.query.page) || 1;
  const limit = parseInt(req.query.limit) || 20;
  const offset = (page - 1) * limit;
  try {
    const result = await pool.query(
      `SELECT b.*,
        (SELECT COUNT(*) FROM copies c
           WHERE c.book_id = b.id AND c.status = 'available') AS available_copies,
        (SELECT COUNT(*) FROM copies c WHERE c.book_id = b.id) AS total_copies
       FROM books b
       WHERE b.title ILIKE $1 OR b.author ILIKE $1 OR b.isbn ILIKE $1
       ORDER BY b.created_at DESC
       LIMIT $2 OFFSET $3`,
      [`%${search}%`, limit, offset],
    );
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Something went wrong" });
  }
});

// PUBLIC: one book with its availability
router.get("/:id", async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT b.*,
        (SELECT COUNT(*) FROM copies c
           WHERE c.book_id = b.id AND c.status = 'available') AS available_copies
       FROM books b WHERE b.id = $1`,
      [req.params.id],
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Book not found" });
    }
    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Something went wrong" });
  }
});

// STAFF ONLY: add a book
router.post(
  "/",
  authenticate,
  authorize("admin", "librarian"),
  async (req, res) => {
    const {
      title,
      author,
      isbn,
      publisher,
      publication_year,
      description,
      cover_image_url,
    } = req.body;
    if (!title) return res.status(400).json({ error: "Title is required" });
    try {
      const result = await pool.query(
        `INSERT INTO books (title, author, isbn, publisher, publication_year, description, cover_image_url)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
        [
          title,
          author,
          isbn,
          publisher,
          publication_year,
          description,
          cover_image_url,
        ],
      );
      res.status(201).json(result.rows[0]);
    } catch (err) {
      if (err.code === "23505")
        return res.status(409).json({ error: "A book with this ISBN exists" });
      console.error(err);
      res.status(500).json({ error: "Something went wrong" });
    }
  },
);

// STAFF ONLY: add a physical copy of a book
router.post(
  "/:id/copies",
  authenticate,
  authorize("admin", "librarian"),
  async (req, res) => {
    const { barcode } = req.body;
    try {
      const result = await pool.query(
        `INSERT INTO copies (book_id, barcode) VALUES ($1, $2) RETURNING *`,
        [req.params.id, barcode || null],
      );
      res.status(201).json(result.rows[0]);
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Something went wrong" });
    }
  },
);

// STAFF: import a book by ISBN from Open Library
router.post('/import/isbn', authenticate, authorize('admin', 'librarian'), async (req, res) => {
  const { isbn } = req.body;
  if (!isbn) return res.status(400).json({ error: 'isbn is required' });
  try {
    const bookRes = await fetch(`https://openlibrary.org/isbn/${isbn}.json`);
    if (!bookRes.ok) return res.status(404).json({ error: 'ISBN not found on Open Library' });
    const data = await bookRes.json();

    // Author needs a second lookup (Open Library stores it by key)
    let author = null;
    if (data.authors?.[0]?.key) {
      const aRes = await fetch(`https://openlibrary.org${data.authors[0].key}.json`);
      if (aRes.ok) author = (await aRes.json()).name;
    }

    const coverId = data.covers?.[0];
    const cover = coverId ? `https://covers.openlibrary.org/b/id/${coverId}-L.jpg` : null;
    const year = data.publish_date ? parseInt(data.publish_date.match(/\d{4}/)?.[0]) || null : null;

    const result = await pool.query(
      `INSERT INTO books (title, author, isbn, publisher, publication_year, cover_image_url)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [data.title, author, isbn, data.publishers?.[0] || null, year, cover]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'This ISBN is already in the catalogue' });
    console.error(err);
    res.status(500).json({ error: 'Something went wrong' });
  }
});

module.exports = router;
