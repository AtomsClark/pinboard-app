-- Phase 2.7: tag demo content + unify originals.
--
-- The placeholder posts we made for layout testing are tagged with
-- `source='seed'`. We want them to:
--   1. live alongside future user-authored posts under one `manual` umbrella
--      (both are "originals" — human-made paper flyers, vs bot ingest);
--   2. stay filterable so we can hide them from the production board on
--      launch day without dropping the rows.
--
-- Approach: add `is_demo INTEGER NOT NULL DEFAULT 0`, mark existing seed
-- rows as demo, then rewrite their source to `manual`.

ALTER TABLE posts ADD COLUMN is_demo INTEGER NOT NULL DEFAULT 0;

UPDATE posts SET is_demo = 1 WHERE source = 'seed';
UPDATE posts SET source = 'manual' WHERE source = 'seed';

CREATE INDEX idx_posts_is_demo ON posts(is_demo);
