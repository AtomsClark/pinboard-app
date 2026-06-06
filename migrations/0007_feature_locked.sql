-- Phase 5.1: feature_locked + auto-feature.
-- The bot can now auto-pin high-signal events to the curated board (e.g. SF
-- tentpoles like Fleet Week). feature_locked=1 means a manual pin/unpin has
-- happened and the bot must not override it on future runs.
--
-- Bot promoter behavior:
--   - On insert, if source.autoFeature(event) returns true, write featured=1.
--   - On re-promote (idempotent INSERT OR IGNORE), no change.
--   - The /api/feature toggle ALSO sets feature_locked=1 so user intent wins.

ALTER TABLE posts ADD COLUMN feature_locked INTEGER NOT NULL DEFAULT 0;
