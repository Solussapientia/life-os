-- One row per synced Life OS account. `body` is encrypted in the browser; the server cannot read it.
CREATE TABLE IF NOT EXISTS docs (
  id         TEXT PRIMARY KEY,   -- derived from the sync code
  token_hash TEXT NOT NULL,      -- SHA-256 of the access token, also derived from the sync code
  version    INTEGER NOT NULL,   -- goes up by one on every save
  body       TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Remote commands for an AI agent. `key_hash` is the SHA-256 of the secret in the agent's address.
CREATE TABLE IF NOT EXISTS agents (
  key_hash   TEXT PRIMARY KEY,
  doc_id     TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS agents_doc ON agents (doc_id);

-- The queue between an agent and the owner's devices. Rows are deleted soon after the reply is collected.
CREATE TABLE IF NOT EXISTS commands (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  doc_id     TEXT NOT NULL,
  rid        TEXT,                          -- optional id from the agent, so a retry is not carried out twice
  input      TEXT NOT NULL,                 -- the command as the agent sent it
  status     TEXT NOT NULL DEFAULT 'new',   -- new -> claimed (a device took it) -> done
  claimed_at INTEGER,
  result     TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS commands_doc ON commands (doc_id, status);
