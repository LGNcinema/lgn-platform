-- Karson, 2026-12:
-- - The Storyboard's tagline, editable in the admin's Storyboard page, in
--   guide_texts. Seeded with the text as it was.
-- - "Improve this section" (Behind the film) asks where the visitor learned
--   what they share: section_feedback.source.
-- Additive: run before the deploy.

INSERT INTO guide_texts (key, value) VALUES
  ('storyboard_tagline', 'Where our stories shape a larger one')
ON CONFLICT (key) DO NOTHING;

ALTER TABLE section_feedback ADD COLUMN IF NOT EXISTS source TEXT;
