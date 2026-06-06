-- Phase 9 perf: denormalize a `posts.effective_at` column so the continuous
-- feed query (and any chronological listing) hits an index instead of a
-- COALESCE-over-LEFT-JOIN expression. The previous shape forced D1 into a
-- full table scan and made /?view=past + /api/feed take 5+ seconds.
--
-- effective_at = COALESCE(events.start_at, posts.start_at, posts.posted_at)
-- Maintained by the bot promoter (src/bot/index.ts) and the manual-post
-- writer (src/pages/api/posts.ts).

ALTER TABLE posts ADD COLUMN effective_at INTEGER NOT NULL DEFAULT 0;

UPDATE posts
   SET effective_at = COALESCE(
     (SELECT events.start_at FROM events WHERE events.promoted_post_id = posts.id AND events.start_at IS NOT NULL),
     posts.start_at,
     posts.posted_at
   );

CREATE INDEX IF NOT EXISTS idx_posts_effective_at ON posts(effective_at);
CREATE INDEX IF NOT EXISTS idx_posts_board_featured_eff ON posts(board_id, featured, effective_at);
