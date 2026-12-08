-- A story's poster and its pre-release teaser (Karson, 2026-12).
--
--   capsule_photos.kind 'poster'   the picture on the story's home page card,
--                                  in place of the video's frame
--   capsule_photos.kind 'teaser'   the picture on the card for the next
--                                  scheduled story, before it goes live
--   capsules.teaser_title          that card's title (e.g. the film's name)
--   capsules.teaser_text           the line under it (e.g. "by Director")
--
-- The home page shows the teaser of the soonest scheduled story (published
-- later by its go-live time) that has one; otherwise its "Coming Soon" card.
--
-- Additive: run before the deploy that reads these.

ALTER TABLE capsules ADD COLUMN IF NOT EXISTS teaser_title TEXT;
ALTER TABLE capsules ADD COLUMN IF NOT EXISTS teaser_text TEXT;

ALTER TABLE capsule_photos DROP CONSTRAINT IF EXISTS capsule_photos_kind_check;
ALTER TABLE capsule_photos
    ADD CONSTRAINT capsule_photos_kind_check CHECK (kind IN ('bts', 'hero', 'logo', 'poster', 'teaser'));
