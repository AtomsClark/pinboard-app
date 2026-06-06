-- Phase 5.2: tags.
-- Composable labels (neighborhoods, topics) on every post. Lighter than
-- boards: filterable, shareable as /t/<tag>, subscribable as
-- /calendars/t/<tag>.ics, but no membership or auth required.
--
-- A post can carry many tags. Tags are written at insert time:
--   - Bot promoter: derived from event title/where via extractTags()
--   - Manual posts: extractTags() over title+body+where, plus any tags the
--                   composer explicitly passed
--
-- Tag values are lowercase, hyphenated: 'mission', 'lowrider', 'pride'.

CREATE TABLE post_tags (
  post_id   TEXT NOT NULL,
  tag       TEXT NOT NULL,
  PRIMARY KEY (post_id, tag),
  FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
);

CREATE INDEX idx_post_tags_tag ON post_tags(tag, post_id);
