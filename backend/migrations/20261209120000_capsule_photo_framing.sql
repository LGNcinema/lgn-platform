-- Where a story picture sits in its frame on the page (Justin, 2026-12): the
-- admin drags and zooms it, as on the Storyboard, and the page shows that
-- part. The file itself is never cut.
--
--   capsule_photos.crop_x / crop_y   the frame's place across the picture's
--                                    spare width / height, 0..1 (0.5 centre)
--   capsule_photos.crop_zoom         how far it is zoomed past filling the
--                                    frame, 1..3
--
-- Additive: run before the deploy that reads these.

ALTER TABLE capsule_photos ADD COLUMN IF NOT EXISTS crop_x DOUBLE PRECISION NOT NULL DEFAULT 0.5;
ALTER TABLE capsule_photos ADD COLUMN IF NOT EXISTS crop_y DOUBLE PRECISION NOT NULL DEFAULT 0.5;
ALTER TABLE capsule_photos ADD COLUMN IF NOT EXISTS crop_zoom DOUBLE PRECISION NOT NULL DEFAULT 1;
