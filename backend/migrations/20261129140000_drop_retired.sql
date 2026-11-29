-- Drops what the 2026-11 design update retired, now that the code that
-- stopped reading it is live in production (the ordering rule in CLAUDE.md).
--
-- capsules.reflect_intro / practice_title, reflections.introduction
--     replaced by the Universal guide's shared intros (guide_texts)
-- contact_submissions, film_submissions
--     Contact and Submit a film are retired; For Filmmakers replaces them
-- user_reflections
--     never called, and contradicts "nothing you write is saved"
-- bts_sections
--     replaced by Behind the film's Filmmaker / Intention / Process
--     (capsules.bts_filmmaker / bts_intention / bts_process)
--
-- Production was snapshotted first to the Neon branch
-- backup/pre-drops-2026-11-29.

ALTER TABLE capsules DROP COLUMN IF EXISTS reflect_intro, DROP COLUMN IF EXISTS practice_title;
ALTER TABLE reflections DROP COLUMN IF EXISTS introduction;
DROP TABLE IF EXISTS contact_submissions, film_submissions, user_reflections, bts_sections;
