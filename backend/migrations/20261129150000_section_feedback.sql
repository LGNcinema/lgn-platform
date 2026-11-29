-- "Improve this section" (Figma, 2026-11-29): a note on the accuracy of one
-- section of a story's Behind the film page, reviewed with question feedback
-- in the admin's Site pages > Feedback.
--
-- section_feedback   which story and section (filmmaker / intention /
--                    process), the note, an optional email for a reply, and
--                    the admin's status (new / reviewed / resolved) and note.
--
-- Additive only, so it is safe to run before the code that uses it is deployed.

CREATE TABLE IF NOT EXISTS section_feedback (
    id SERIAL PRIMARY KEY,
    capsule_id INTEGER NULL REFERENCES capsules(id) ON DELETE SET NULL,
    film_title TEXT NULL,
    section VARCHAR(16) NOT NULL CHECK (section IN ('filmmaker', 'intention', 'process')),
    message TEXT NOT NULL,
    email TEXT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'reviewed', 'resolved')),
    admin_note TEXT NULL,
    created_at TIMESTAMP DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_section_feedback_status ON section_feedback (status, created_at);
