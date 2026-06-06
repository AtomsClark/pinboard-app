-- Mark date-only bot events as all-day so the ICS builder emits
-- DTSTART;VALUE=DATE instead of a midnight-to-1am timed block.
ALTER TABLE events ADD COLUMN all_day INTEGER NOT NULL DEFAULT 0;
