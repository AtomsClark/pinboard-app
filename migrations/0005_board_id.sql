-- Phase 2.11 (groundwork for Phase 7): pre-add posts.board_id.
--
-- The personal/group-board feature ships after auth (Phase 7), but adding
-- the column now avoids a future ALTER on a full production table. Every
-- existing post — bot ingest, originals, demo seed rows — lives on the
-- built-in 'public' board (a.k.a. "the wall").
--
-- When boards lands we'll:
--   1. Create `boards`, `board_members`, `board_invites`, `cross_pins` tables.
--   2. Add `WHERE board_id = ?` to listPosts.
--   3. Route `/b/<slug>/...` to the same Board renderer with the slug applied.
--   4. Allow the composer to write posts to any board the user can post to.
--
-- Until then the column is invisible — the value is always 'public' and no
-- query reads it.

ALTER TABLE posts ADD COLUMN board_id TEXT NOT NULL DEFAULT 'public';

CREATE INDEX idx_posts_board ON posts(board_id, month_key, posted_at DESC);
