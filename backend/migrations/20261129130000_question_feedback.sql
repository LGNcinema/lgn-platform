-- "Improve this question" (Figma popup 8, 2026-11-29): feedback on one
-- question of a story's Reflect or Practice, reviewed in the admin's Site
-- pages > Question feedback.
--
-- question_feedback   which story, section, circle and version; the question
--                     as it read then; the reasons ticked (comma-separated:
--                     generic, confusing, insensitive, spoilers, inaccurate);
--                     an optional better question and name to credit; and
--                     the admin's status (new / reviewed / resolved) and note.
--
-- Additive only, so it is safe to run before the code that uses it is deployed.

CREATE TABLE IF NOT EXISTS question_feedback (
    id SERIAL PRIMARY KEY,
    capsule_id INTEGER NULL REFERENCES capsules(id) ON DELETE SET NULL,
    film_title TEXT NULL,
    section VARCHAR(16) NOT NULL CHECK (section IN ('reflect', 'practice')),
    dimension VARCHAR(16) NOT NULL CHECK (dimension IN ('self', 'neighbor', 'world')),
    version VARCHAR(16) NOT NULL CHECK (version IN ('universal', 'ai', 'lgn', 'filmmaker')),
    question TEXT NOT NULL,
    reasons TEXT NULL,
    suggestion TEXT NULL,
    credit_name TEXT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'reviewed', 'resolved')),
    admin_note TEXT NULL,
    created_at TIMESTAMP DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_question_feedback_status ON question_feedback (status, created_at);
