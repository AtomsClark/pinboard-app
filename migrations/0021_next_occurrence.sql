-- Recurring posts always show in the upcoming feed (see lib/feed.ts), but they
-- were sorted by `effective_at` = their first occurrence, which is in the past,
-- so they pinned themselves to the very top of the oldest-first feed. Roll a
-- denormalized "next occurrence" sort key forward instead.
--
-- next_occurrence_at = recurrence ? nextOccurrenceMs(anchor, rule, today) : NULL
-- Computed in JS (calendar math SQLite can't do): set on write by the manual
-- post writer (api/posts.ts) and refreshed each cron run (src/bot/index.ts).
-- NULL for non-recurring rows; the feed falls back to effective_at via COALESCE.

ALTER TABLE posts ADD COLUMN next_occurrence_at INTEGER;

CREATE INDEX IF NOT EXISTS idx_posts_sort_upcoming
  ON posts(board_id, featured, COALESCE(next_occurrence_at, effective_at));
