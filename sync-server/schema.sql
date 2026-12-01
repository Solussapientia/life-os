-- One row per synced Life OS account. `body` is encrypted in the browser; the server cannot read it.
CREATE TABLE IF NOT EXISTS docs (
  id         TEXT PRIMARY KEY,   -- derived from the sync code
  token_hash TEXT NOT NULL,      -- SHA-256 of the access token, also derived from the sync code
  version    INTEGER NOT NULL,   -- goes up by one on every save
  body       TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
