-- Nullable public share token for boards (minted on demand, like users.ics_token).
-- Partial unique index so the many NULLs (unshared boards) don't collide.
ALTER TABLE boards ADD COLUMN share_token TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_boards_share_token
  ON boards(share_token) WHERE share_token IS NOT NULL;
