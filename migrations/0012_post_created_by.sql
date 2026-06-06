-- Replace the pre-auth edit_token / localStorage flow with proper
-- user-linked ownership. Manual posts created from this migration forward
-- carry the author's user id. Older posts have created_by = NULL and stay
-- editable only via the edit_token fallback for one more session.

ALTER TABLE posts ADD COLUMN created_by TEXT;
CREATE INDEX IF NOT EXISTS idx_posts_created_by ON posts(created_by);
