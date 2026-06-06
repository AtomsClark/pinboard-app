-- Phase 2.11: pre-auth ownership.
-- edit_token is a one-time random secret returned to the composer on create.
-- The composer stashes it in localStorage; the card back shows ✎/🗑 only when
-- localStorage has a matching token. PATCH/DELETE /api/posts/<id> require it
-- via header `x-edit-token`. Migrated away in Phase 6 when posts.created_by
-- replaces this with auth-backed ownership.

ALTER TABLE posts ADD COLUMN edit_token TEXT;
