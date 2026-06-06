-- The cron enriches featured bot cards that lack a poster image by scraping
-- their event page for an og:image (src/bot/index.ts enrichMissingImages).
-- This flag marks the ones we've already tried so a page with no usable image
-- isn't re-fetched every run. Set to 1 on attempt, success or not.

ALTER TABLE posts ADD COLUMN image_checked INTEGER NOT NULL DEFAULT 0;
