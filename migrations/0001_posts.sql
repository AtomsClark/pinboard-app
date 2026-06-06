-- Phase 1: posts table only.
-- Users/sessions/invites land in 0002_users.sql.
-- Bot events/sources land in 0003_bot.sql.

CREATE TABLE posts (
  id              TEXT    PRIMARY KEY,

  -- Authoring (denormalized for now; FK to users in Phase 2)
  author_id       TEXT,                       -- nullable: bot or pre-auth seed
  author_display  TEXT    NOT NULL,           -- shown as "by @<display>" on card
  source          TEXT    NOT NULL,           -- 'manual' | 'bot:<source-id>' | 'seed'

  -- Visual
  paper           TEXT    NOT NULL CHECK (paper IN (
                    'a4','postit','index','polaroid','halfsheet',
                    'receipt','business','concert','matchbook','ticket','ribbon'
                  )),
  color           TEXT,                       -- per-paper color variant
  pin             TEXT    NOT NULL CHECK (pin IN (
                    'red','blue','yellow','green','silver','black'
                  )),

  -- Content
  title           TEXT    NOT NULL,
  body            TEXT,
  date_text       TEXT,                       -- human-readable, e.g. "Sun May 11 · 3pm"
  where_text      TEXT,
  url             TEXT,
  image           TEXT,                       -- R2 key or absolute URL
  caption         TEXT,                       -- polaroid back caption

  -- Receipt-only
  receipt_vendor       TEXT,
  receipt_total        TEXT,
  receipt_items_json   TEXT,                  -- JSON array [{name,price}, ...]

  -- Lifecycle
  posted_at       INTEGER NOT NULL,           -- unix ms
  hidden_at       INTEGER,                    -- moderation: hide without deleting
  month_key       TEXT    NOT NULL            -- 'YYYY-MM' from posted_at, indexed for archive lookup
);

CREATE INDEX idx_posts_month       ON posts(month_key, posted_at DESC);
CREATE INDEX idx_posts_posted_at   ON posts(posted_at DESC);
CREATE INDEX idx_posts_author      ON posts(author_id);
CREATE INDEX idx_posts_source      ON posts(source);
