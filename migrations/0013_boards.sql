-- Phase 7: personal + group boards.
--
-- Posts already carry `board_id` (migration 0005). This adds the actual
-- board metadata, membership, invites, and cross-pin references.
--
-- The built-in 'public' board ("the wall") is seeded with a sentinel owner so
-- the boards table can still require NOT NULL on owner_id. Real personal /
-- group boards reference real user ids.

CREATE TABLE boards (
  slug          TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  description   TEXT,
  kind          TEXT NOT NULL DEFAULT 'group',     -- 'public' | 'personal' | 'group'
  owner_id      TEXT NOT NULL,                      -- 'system' for the public board
  created_at    INTEGER NOT NULL
);

CREATE TABLE board_members (
  board_slug    TEXT NOT NULL,
  user_id       TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'member',     -- 'owner' | 'admin' | 'member'
  joined_at     INTEGER NOT NULL,
  PRIMARY KEY (board_slug, user_id),
  FOREIGN KEY (board_slug) REFERENCES boards(slug) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX idx_board_members_user ON board_members(user_id);

CREATE TABLE board_invites (
  code          TEXT PRIMARY KEY,
  board_slug    TEXT NOT NULL,
  issued_by     TEXT NOT NULL,
  label         TEXT,
  max_uses      INTEGER NOT NULL DEFAULT 1,
  used_count    INTEGER NOT NULL DEFAULT 0,
  expires_at    INTEGER,
  created_at    INTEGER NOT NULL,
  FOREIGN KEY (board_slug) REFERENCES boards(slug) ON DELETE CASCADE
);
CREATE INDEX idx_board_invites_board ON board_invites(board_slug);

-- A cross-pin is a *reference* to a post that lives on another board. The
-- canonical post still belongs to its origin board (e.g. 'public'); the
-- cross_pins row makes it show up on the destination board too.
CREATE TABLE cross_pins (
  board_slug    TEXT NOT NULL,
  post_id       TEXT NOT NULL,
  pinned_by     TEXT NOT NULL,
  pinned_at     INTEGER NOT NULL,
  PRIMARY KEY (board_slug, post_id),
  FOREIGN KEY (board_slug) REFERENCES boards(slug) ON DELETE CASCADE,
  FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
);
CREATE INDEX idx_cross_pins_post ON cross_pins(post_id);
CREATE INDEX idx_cross_pins_board ON cross_pins(board_slug, pinned_at DESC);

-- Seed the public board so /b/public resolves and ownership checks have a row.
INSERT INTO boards (slug, name, kind, owner_id, created_at)
VALUES ('public', 'public', 'public', 'system', 0);
