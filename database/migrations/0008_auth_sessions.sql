-- Additive schema; no existing diary tables or rows are modified.
CREATE TABLE IF NOT EXISTS auth_sessions (
  token_digest TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires ON auth_sessions(expires_at);
CREATE TABLE IF NOT EXISTS auth_login_throttle (
  bucket TEXT PRIMARY KEY,
  window_until INTEGER NOT NULL,
  attempts INTEGER NOT NULL CHECK(attempts >= 0)
);
CREATE INDEX IF NOT EXISTS idx_auth_login_throttle_expires ON auth_login_throttle(window_until);
