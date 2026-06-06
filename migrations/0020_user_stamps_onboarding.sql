-- Phase 11/12/14: profile stamps + onboarding state.
--
-- avatar_url    — URL of the user's "stamp" (R2 /i/<key> or external). NULL
--                 means we fall back to a generated initial-circle SVG.
-- onboarded_at  — ms epoch when the new-member tour was dismissed. NULL means
--                 the tour modal should auto-open on first /feed load.

ALTER TABLE users ADD COLUMN avatar_url TEXT;
ALTER TABLE users ADD COLUMN onboarded_at INTEGER;
