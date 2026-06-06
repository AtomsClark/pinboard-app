-- Resolved @mentions in comments + manual post bodies. Written at comment/post
-- create (and reconciled on post edit). Read path is a future notifications
-- phase. comment_id NULL => the mention is in a post body.
CREATE TABLE mentions (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL,
  comment_id TEXT,
  mentioned_user_id TEXT NOT NULL,
  mentioned_by TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_mentions_user ON mentions (mentioned_user_id);
