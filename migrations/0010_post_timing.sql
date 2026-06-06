-- Phase: manual posts in calendar feeds. Bot events already carry their own
-- timing in `events.start_at/end_at`; this gives manual posts the same shape.
-- `all_day = 1` means the ICS feed should emit DTSTART;VALUE=DATE so calendar
-- apps render the card across the whole day instead of as a midnight-1am block.

ALTER TABLE posts ADD COLUMN start_at INTEGER;
ALTER TABLE posts ADD COLUMN end_at   INTEGER;
ALTER TABLE posts ADD COLUMN all_day  INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_posts_start_at ON posts(start_at);
