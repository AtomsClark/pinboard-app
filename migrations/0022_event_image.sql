-- Poster images for bot cards. Sources that expose a native image (e.g.
-- SeatGeek performer art) carry it on the event row; the promoter resolves a
-- final image (native, else og:image scraped from the event url), caches it
-- into R2, and writes the served path to posts.image (which already exists for
-- manual uploads). `events.image` is the raw upstream URL before caching.

ALTER TABLE events ADD COLUMN image TEXT;
