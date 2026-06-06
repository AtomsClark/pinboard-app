-- Per-post override of the polaroid photo crop position. Stores a CSS
-- background-position value like 'center', 'top left', '50% 25%'. NULL =
-- legacy behavior (center).
ALTER TABLE posts ADD COLUMN image_position TEXT;
