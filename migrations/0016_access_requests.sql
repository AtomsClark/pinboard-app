-- "Request access" queue for unauthenticated visitors. Admin reviews these
-- and either issues an invite (which the requester claims via the normal
-- /login flow) or marks as denied/handled.

CREATE TABLE access_requests (
  id           TEXT PRIMARY KEY,
  email        TEXT NOT NULL,
  note         TEXT,
  user_agent   TEXT,
  created_at   INTEGER NOT NULL,
  status       TEXT NOT NULL DEFAULT 'pending',  -- 'pending' | 'invited' | 'denied'
  handled_at   INTEGER,
  handled_by   TEXT,
  invite_code  TEXT
);
CREATE INDEX idx_access_requests_status ON access_requests(status, created_at DESC);
