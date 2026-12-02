-- Behind the film's written part becomes three fixed sections (Figma
-- "BEHIND THE FILM", 2026-11-29): Filmmaker, Intention and Process, each a
-- text on the film, edited on the admin's Behind the film tab.
--
-- capsules.bts_filmmaker / bts_intention / bts_process   the three texts
-- guide_texts bts_intention_button / bts_process_button  the button under
--     Intention and under Process, the same on every film for now
--     ("Label | URL"; hidden while empty)
--
-- Sections already headed Filmmaker, Intention or Process are copied across.
-- bts_sections itself stays until the code that stops reading it is live;
-- see the held drop in CLAUDE.md. Additive only, so it is safe to run before
-- the code that uses it is deployed.

ALTER TABLE capsules
    ADD COLUMN IF NOT EXISTS bts_filmmaker TEXT NULL,
    ADD COLUMN IF NOT EXISTS bts_intention TEXT NULL,
    ADD COLUMN IF NOT EXISTS bts_process TEXT NULL;

UPDATE capsules c
SET bts_filmmaker = COALESCE(c.bts_filmmaker, (
        SELECT s.body FROM bts_sections s
        WHERE s.capsule_id = c.id AND lower(trim(s.heading)) = 'filmmaker'
        ORDER BY s.position, s.id LIMIT 1)),
    bts_intention = COALESCE(c.bts_intention, (
        SELECT s.body FROM bts_sections s
        WHERE s.capsule_id = c.id AND lower(trim(s.heading)) = 'intention'
        ORDER BY s.position, s.id LIMIT 1)),
    bts_process = COALESCE(c.bts_process, (
        SELECT s.body FROM bts_sections s
        WHERE s.capsule_id = c.id AND lower(trim(s.heading)) = 'process'
        ORDER BY s.position, s.id LIMIT 1));

INSERT INTO guide_texts (key, value) VALUES
    ('bts_intention_button', ''),
    ('bts_process_button', '')
ON CONFLICT (key) DO NOTHING;
