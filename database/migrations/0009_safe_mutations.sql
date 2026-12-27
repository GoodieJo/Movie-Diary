-- Additive operation identifiers keep retries associated with the intended records.
-- Existing rows retain NULL in the new columns; no historical data is changed.
ALTER TABLE movies ADD COLUMN create_request_id TEXT;
ALTER TABLE diary_entries ADD COLUMN create_request_id TEXT;
ALTER TABLE diary_entries ADD COLUMN create_request_hash TEXT;
ALTER TABLE diary_entries ADD COLUMN create_completed INTEGER NOT NULL DEFAULT 1;
ALTER TABLE diary_entries ADD COLUMN edit_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE diary_entries ADD COLUMN last_edit_request_id TEXT;
ALTER TABLE wishlist ADD COLUMN create_request_id TEXT;
ALTER TABLE wishlist ADD COLUMN create_request_hash TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_movies_create_request ON movies(create_request_id) WHERE create_request_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_entries_create_request ON diary_entries(create_request_id) WHERE create_request_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_wishlist_create_request ON wishlist(create_request_id) WHERE create_request_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS uploaded_images (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL UNIQUE,
  content_sha256 TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('entry','album')),
  object_key TEXT NOT NULL UNIQUE,
  image_url TEXT NOT NULL UNIQUE,
  content_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL CHECK (byte_size > 0 AND byte_size <= 10485760),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
