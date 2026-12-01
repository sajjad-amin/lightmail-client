-- Browser sessions (id is SHA-256 hex hash of the opaque cookie token)
CREATE TABLE IF NOT EXISTS browser_sessions (
    id TEXT PRIMARY KEY NOT NULL,
    created_at INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_browser_sessions_expires_at
    ON browser_sessions(expires_at);

-- Multi-account slots within a browser session (/u/0, /u/1, ...)
CREATE TABLE IF NOT EXISTS session_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL REFERENCES browser_sessions(id) ON DELETE CASCADE,
    slot_index INTEGER NOT NULL,
    email TEXT NOT NULL,
    display_name TEXT NOT NULL,
    jmap_account_id TEXT NOT NULL,
    encrypted_secret BLOB NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE(session_id, email),
    UNIQUE(session_id, slot_index)
);

CREATE INDEX IF NOT EXISTS idx_session_accounts_session_id
    ON session_accounts(session_id);
