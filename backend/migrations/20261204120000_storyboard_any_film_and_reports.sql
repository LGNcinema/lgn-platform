-- Storyboard (Karson, 2026-12):
--
-- 1. Stories about any film, not only LGN's. A story keeps its LGN film in
--    capsule_id when it has one; otherwise capsule_id is NULL and the film
--    the author named is in film_title / film_year.
-- 2. "Report this story" goes to the admin (Feedback and requests > Story
--    reports) instead of an email: storyboard_reports.
--
-- Additive: run before the deploy that reads these.

ALTER TABLE storyboard_submissions ALTER COLUMN capsule_id DROP NOT NULL;

ALTER TABLE storyboard_submissions
    ADD COLUMN IF NOT EXISTS film_title TEXT NULL,
    ADD COLUMN IF NOT EXISTS film_year VARCHAR(10) NULL;

CREATE TABLE IF NOT EXISTS storyboard_reports (
    id SERIAL PRIMARY KEY,
    submission_id INTEGER NOT NULL REFERENCES storyboard_submissions(id) ON DELETE CASCADE,
    -- Comma-separated: spam, offensive, private, other.
    reasons TEXT NULL,
    note TEXT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'reviewed', 'resolved')),
    admin_note TEXT NULL,
    created_at TIMESTAMP DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_storyboard_reports_status ON storyboard_reports (status, created_at);
