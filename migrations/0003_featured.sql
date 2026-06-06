-- Phase 2.5: featured-vs-firehose split.
--
-- The board (/, /m/<month>) shows only featured posts. /discover shows every
-- post including unfeatured bot ingest. Manual + seed posts default to
-- featured; bot posts default to unfeatured and must be promoted via the
-- pin-to-board action.

ALTER TABLE posts ADD COLUMN featured INTEGER NOT NULL DEFAULT 0;

-- Backfill: existing seed/manual posts go straight to the board; existing bot
-- posts stay unfeatured (they're firehose unless explicitly pinned).
UPDATE posts SET featured = 1 WHERE source = 'seed' OR source = 'manual';

CREATE INDEX idx_posts_featured ON posts(featured, month_key, posted_at DESC);
