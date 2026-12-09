-- China Mobile 139 Personal New source state.
-- The Authorization is stored only as an AES-256-GCM envelope. Never add plaintext
-- account identifiers, Authorization values, passwords, or MailCookies here.

CREATE TABLE IF NOT EXISTS source_139_credential (
  id INTEGER NOT NULL PRIMARY KEY CHECK(id = 1),
  credential_envelope TEXT NOT NULL,
  display_label TEXT NOT NULL DEFAULT '中國移動雲盤 139',
  personal_cloud_host TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'connected' CHECK(status IN ('connected','reauth_required')),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- A cache of IDs returned by the currently linked 139 account. It is cleared
-- whenever the account is relinked/disconnected; FRAME catalogue rows remain.
CREATE TABLE IF NOT EXISTS source_139_file_refs (
  path TEXT NOT NULL PRIMARY KEY,
  parent_path TEXT NOT NULL,
  parent_file_id TEXT NOT NULL,
  file_id TEXT NOT NULL,
  file_type TEXT NOT NULL CHECK(file_type IN ('folder','file')),
  name TEXT NOT NULL,
  size_bytes INTEGER NOT NULL DEFAULT 0 CHECK(size_bytes >= 0),
  modified_at TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_source_139_file_refs_parent
  ON source_139_file_refs(parent_path, parent_file_id, name);

-- 139 Personal New uses pageCursor rather than a numeric page number. Store
-- only the cursor for each path/account-folder pair, never authorization data.
CREATE TABLE IF NOT EXISTS source_139_page_cursors (
  path TEXT NOT NULL,
  folder_file_id TEXT NOT NULL,
  page_number INTEGER NOT NULL CHECK(page_number >= 2),
  cursor TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(path, folder_file_id, page_number)
);
