-- Users can be deactivated by an admin
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true;

-- Loans gain renewal tracking + fine payment fields
ALTER TABLE loans ADD COLUMN IF NOT EXISTS renewals INT NOT NULL DEFAULT 0;
ALTER TABLE loans ADD COLUMN IF NOT EXISTS fine_paid BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE loans ADD COLUMN IF NOT EXISTS payment_reference TEXT;
ALTER TABLE loans ADD COLUMN IF NOT EXISTS overdue_notified BOOLEAN NOT NULL DEFAULT false;

-- The reservation queue
CREATE TABLE IF NOT EXISTS reservations (
  id SERIAL PRIMARY KEY,
  book_id INT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  member_id INT NOT NULL REFERENCES users(id),
  copy_id INT REFERENCES copies(id),   -- the copy held for them, once ready
  status TEXT NOT NULL DEFAULT 'pending'
         CHECK (status IN ('pending','ready','fulfilled','cancelled','expired')),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  ready_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ
);

-- Speeds up "oldest pending reservation for this book"
CREATE INDEX IF NOT EXISTS idx_reservations_queue
  ON reservations (book_id, status, created_at);

-- A member can't sit in the queue for the same book twice
CREATE UNIQUE INDEX IF NOT EXISTS uniq_active_reservation
  ON reservations (book_id, member_id)
  WHERE status IN ('pending','ready');

-- Notifications (in-app for now; email/SMS later)
CREATE TABLE IF NOT EXISTS notifications (
  id SERIAL PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id),
  type TEXT NOT NULL,
  message TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications (user_id, is_read);