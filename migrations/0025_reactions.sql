-- Phase 21: emoji tap-reactions on posts. One row per (post, user, emoji).
-- Toggle semantics mirror rsvps. Allowed emoji are validated in app code
-- (lib/social.ts REACTION_EMOJI), not the schema.
CREATE TABLE reactions (
  post_id    TEXT NOT NULL,
  user_id    TEXT NOT NULL,
  emoji      TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, user_id, emoji),
  FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
);
CREATE INDEX idx_reactions_post ON reactions(post_id);
