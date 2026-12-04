-- The AI-started guide pipeline ("LGN Library: AI-Started Guide Pipeline"):
-- research -> writing -> review, each step saved before the next begins.
--
-- film_guides      Where the pipeline is for one outside film, what each step
--                  produced (brief, guide, review), the tags, and what LGN decided
--                  (cleared flags, edits, restore, notes). One row per external film.
-- film_ai_runs     One generation's log: model, input, output, tokens and cost per
--                  step, failed drafts with the review's reasons, errors.
-- film_ai_prompts  The three prompts as an editable, versioned setting (not code).
--                  Version 1 of each is inserted by the app the first time it is
--                  needed, from the doc's text.
-- question_feedback.tmdb_id  "Improve this question" on any film, not only a story.
--
-- Additive only, so it is safe to run before the code that uses it is deployed;
-- idempotent, so a re-run changes nothing.

CREATE TABLE IF NOT EXISTS film_guides (
    id SERIAL PRIMARY KEY,
    external_film_id INTEGER NOT NULL REFERENCES external_films(id) ON DELETE CASCADE,
    status VARCHAR(24) NOT NULL DEFAULT 'none' CHECK (status IN (
        'none', 'generating', 'published', 'universal_only', 'awaiting_review',
        'held', 'confirmed_harmful', 'kept_held', 'excluded', 'failed')),
    stage VARCHAR(12) NOT NULL DEFAULT 'research' CHECK (stage IN (
        'research', 'writing', 'review', 'rewrite', 'review2', 'done')),
    lease_until TIMESTAMP NULL,
    attempted_at TIMESTAMP NULL,
    failures INTEGER NOT NULL DEFAULT 0,
    run_id INTEGER NULL,
    brief JSONB NULL,
    guide JSONB NULL,
    review JSONB NULL,
    prompt_versions JSONB NULL,
    tags JSONB NULL,
    held_reason VARCHAR(40) NULL,
    review_reason TEXT NULL,
    lgn_cleared JSONB NULL,
    guide_edited_at TIMESTAMP NULL,
    rating_override VARCHAR(16) NULL,
    stand_taking_note TEXT NULL,
    watch_note TEXT NULL,
    storyboard_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT now(),
    updated_at TIMESTAMP DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS ix_film_guides_external_film_id ON film_guides (external_film_id);
CREATE INDEX IF NOT EXISTS ix_film_guides_status ON film_guides (status);

CREATE TABLE IF NOT EXISTS film_ai_runs (
    id SERIAL PRIMARY KEY,
    external_film_id INTEGER NULL REFERENCES external_films(id) ON DELETE SET NULL,
    tmdb_id INTEGER NULL,
    triggered_by VARCHAR(16) NOT NULL DEFAULT 'visit' CHECK (triggered_by IN (
        'visit', 'restore', 'clear', 'release', 'cli', 'admin')),
    started_at TIMESTAMP DEFAULT now(),
    finished_at TIMESTAMP NULL,
    outcome VARCHAR(24) NULL,
    steps JSONB NULL,
    tokens_in INTEGER NOT NULL DEFAULT 0,
    tokens_out INTEGER NOT NULL DEFAULT 0,
    searches INTEGER NOT NULL DEFAULT 0,
    cost_usd DOUBLE PRECISION NULL,
    error TEXT NULL
);

CREATE INDEX IF NOT EXISTS ix_film_ai_runs_external_film_id ON film_ai_runs (external_film_id);
CREATE INDEX IF NOT EXISTS ix_film_ai_runs_tmdb_id ON film_ai_runs (tmdb_id);
CREATE INDEX IF NOT EXISTS ix_film_ai_runs_started_at ON film_ai_runs (started_at);

CREATE TABLE IF NOT EXISTS film_ai_prompts (
    id SERIAL PRIMARY KEY,
    name VARCHAR(16) NOT NULL CHECK (name IN ('research', 'writing', 'review')),
    version INTEGER NOT NULL,
    body TEXT NOT NULL,
    note TEXT NULL,
    active BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT now(),
    CONSTRAINT uq_film_ai_prompts_name_version UNIQUE (name, version)
);

CREATE INDEX IF NOT EXISTS ix_film_ai_prompts_name ON film_ai_prompts (name);

ALTER TABLE question_feedback ADD COLUMN IF NOT EXISTS tmdb_id INTEGER NULL;
