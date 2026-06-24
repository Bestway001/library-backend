CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin','librarian','member')),
  is_active BOOLEAN NOT NULL DEFAULT true,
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
  status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available','borrowed','reserved','lost')),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS loans (
  id SERIAL PRIMARY KEY,
  copy_id INT NOT NULL REFERENCES copies(id),
  member_id INT NOT NULL REFERENCES users(id),
  issue_date TIMESTAMPTZ DEFAULT NOW(),
  due_date TIMESTAMPTZ NOT NULL,
  return_date TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','returned')),
  fine_amount NUMERIC(10,2) DEFAULT 0,
  renewals INT NOT NULL DEFAULT 0,
  fine_paid BOOLEAN NOT NULL DEFAULT false,
  payment_reference TEXT,
  overdue_notified BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS reservations (
  id SERIAL PRIMARY KEY,
  book_id INT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  member_id INT NOT NULL REFERENCES users(id),
  copy_id INT REFERENCES copies(id),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','ready','fulfilled','cancelled','expired')),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  ready_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS notifications (
  id SERIAL PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id),
  type TEXT NOT NULL,
  message TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_copies_book ON copies (book_id, status);
CREATE INDEX IF NOT EXISTS idx_loans_member ON loans (member_id);
CREATE INDEX IF NOT EXISTS idx_reservations_queue ON reservations (book_id, status, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_active_reservation
  ON reservations (book_id, member_id) WHERE status IN ('pending','ready');
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications (user_id, is_read);