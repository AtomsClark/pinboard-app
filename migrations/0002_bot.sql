-- Phase 2: bot ingestion.
-- Raw events live here, deduped per (source, external_id).
-- Promotion to a bulletin post sets `promoted_post_id`.

CREATE TABLE events (
  id                 TEXT    PRIMARY KEY,        -- {source}:{external_id} composite

  source             TEXT    NOT NULL,           -- e.g. 'funcheap', 'datasf-permits'
  external_id        TEXT    NOT NULL,           -- source's stable id (RSS guid, dataset row id)

  title              TEXT    NOT NULL,
  description        TEXT,                       -- plain text, HTML stripped
  url                TEXT,
  start_at           INTEGER,                    -- unix ms; nullable when source omits time
  end_at             INTEGER,
  where_text         TEXT,
  topics_json        TEXT    NOT NULL DEFAULT '[]', -- JSON array of topic tags

  raw_json           TEXT,                       -- full raw payload, for debugging

  ingested_at        INTEGER NOT NULL,           -- unix ms
  promoted_post_id   TEXT,                       -- FK posts.id (null until promoted)

  UNIQUE(source, external_id)
);

CREATE INDEX idx_events_ingested ON events(ingested_at DESC);
CREATE INDEX idx_events_unpromoted ON events(promoted_post_id) WHERE promoted_post_id IS NULL;
CREATE INDEX idx_events_source ON events(source);

-- Bot run log — tracks each ingest cycle for debugging without bloating events.
CREATE TABLE bot_runs (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at   INTEGER NOT NULL,
  finished_at  INTEGER,
  source       TEXT    NOT NULL,                 -- which source this run was for
  fetched      INTEGER NOT NULL DEFAULT 0,
  inserted     INTEGER NOT NULL DEFAULT 0,
  promoted     INTEGER NOT NULL DEFAULT 0,
  error        TEXT
);

CREATE INDEX idx_bot_runs_started ON bot_runs(started_at DESC);
