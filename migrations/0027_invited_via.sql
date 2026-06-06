-- Phase 24 — member invites: record which invite code a user redeemed at
-- signup, so a member can see who took each of their invites. Nullable, no FK
-- (codes can be revoked); a soft historical link only.
ALTER TABLE users ADD COLUMN invited_via TEXT;
