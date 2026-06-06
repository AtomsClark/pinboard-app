-- The existing `idx_events_unpromoted` is a partial index (only rows where
-- promoted_post_id IS NULL — there to help the bot promoter find candidates).
-- The feed / listPosts LEFT JOIN goes the OTHER direction (`e.promoted_post_id
-- = p.id`) and the partial index can't serve it, so D1 was doing a full
-- events-table scan per joined row. Adding the full-coverage index drops
-- /?view=past + back-room query times by another ~50-70%.

CREATE INDEX IF NOT EXISTS idx_events_promoted_post_id ON events(promoted_post_id);

-- created_by is also LEFT JOINed for the author display + edit-ownership
-- check. Same logic — without the index every joined row scans users.
CREATE INDEX IF NOT EXISTS idx_posts_created_by ON posts(created_by);
