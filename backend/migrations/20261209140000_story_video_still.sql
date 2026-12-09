-- A story's video still (Justin, 2026-12): an uploaded picture on the Watch
-- tab's player before it's pressed, in place of the frame Vimeo supplies
-- (films.thumbnail_url). Separate from the home page card's poster.
--
--   capsule_photos.kind 'still'
--
-- Additive (widens the kinds allowed): run before the deploy that uses it.

ALTER TABLE capsule_photos DROP CONSTRAINT IF EXISTS capsule_photos_kind_check;
ALTER TABLE capsule_photos
    ADD CONSTRAINT capsule_photos_kind_check CHECK (kind IN ('bts', 'hero', 'logo', 'poster', 'teaser', 'still'));
