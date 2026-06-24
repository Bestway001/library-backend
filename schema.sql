CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member'
       CHECK (role IN ('admin', 'librarian', 'member')),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS books (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  author TEXT,
  isbn TEXT UNIQUE,
  publisher TEXT,
  publication_year INT,
  description TEXT,
  cover_image_url TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS copies (
  id SERIAL PRIMARY KEY,
  book_id INT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  barcode TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'available'
         CHECK (status IN ('available', 'borrowed', 'reserved', 'lost')),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS loans (
  id SERIAL PRIMARY KEY,
  copy_id INT NOT NULL REFERENCES copies(id),
  member_id INT NOT NULL REFERENCES users(id),
  issue_date TIMESTAMPTZ DEFAULT NOW(),
  due_date TIMESTAMPTZ NOT NULL,
  return_date TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'active'
         CHECK (status IN ('active', 'returned')),
  fine_amount NUMERIC(10,2) DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_copies_book ON copies (book_id, status);
CREATE INDEX IF NOT EXISTS idx_loans_member ON loans (member_id);