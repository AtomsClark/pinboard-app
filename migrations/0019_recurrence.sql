-- Phase 10: recurring manual posts (weekly community markets, monthly meetups,
-- annual birthdays, "permanent" wall pins).
--
-- Stored as a small RRULE-ish string in `posts.recurrence`:
--   'PERMANENT'                       — always shown in upcoming feed
--   'FREQ=DAILY'                      — every day
--   'FREQ=WEEKLY'                     — same weekday each week
--   'FREQ=WEEKLY;INTERVAL=2'          — every other week
--   'FREQ=MONTHLY'                    — same date each month
--   'FREQ=YEARLY'                     — same date each year
-- Optional `recurrence_until` (unix ms) caps the series.
--
-- Read-time expansion only — no row multiplication. listFeed picks recurring
-- posts up via a separate clause and ALWAYS shows them in the upcoming feed
-- regardless of effective_at, so the user's mental model ("this recurs, it'll
-- be on again soon") matches reality.

ALTER TABLE posts ADD COLUMN recurrence TEXT;
ALTER TABLE posts ADD COLUMN recurrence_until INTEGER;

CREATE INDEX IF NOT EXISTS idx_posts_recurrence ON posts(recurrence) WHERE recurrence IS NOT NULL;
