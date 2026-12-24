-- Beyond the Screen (the Library): search any film on TMDB and Reflect / Practice on it, with an
-- AI-started guide written for it ("LGN Library: AI-Started Guides (v2)", Dec 14, 2026).
--
-- external_films   LGN's settings for one outside film, keyed by TMDB id. Nothing from TMDB itself
--                  is stored (its terms), only LGN's choices. handling: normal | ai_off.
-- film_prompts     LGN's own questions (reflect) and actions (practice) for a film. Universal is the
--                  site-wide guide (guide_texts); the AI-started guide lives in film_guides.
-- film_feedback    "Report a problem" on a film's page, and "Can't find it?" in the search.
-- site_settings    Site-wide switches flipped in the admin. No row = the server's default
--                  (BEYOND_THE_SCREEN_ENABLED, off unless set).
-- film_guides      Where the guide pipeline is for one film (research -> writing -> review, each
--                  step saved before the next), what each step produced, its tags, and what LGN
--                  decided. One row per film.
-- film_ai_runs     One generation's log: model, input, output, tokens and cost per step, failed
--                  drafts with the review's issues, errors.
-- film_ai_prompts  The three prompts as an editable, versioned setting. The app inserts version 1
--                  of each from the doc's text the first time it is needed.
-- question_feedback.tmdb_id, section_feedback.tmdb_id
--                  "Improve this question / section" on any film, not only a story.
--
-- Additive, so it runs before the deploy; idempotent, so a re-run changes nothing.

CREATE TABLE IF NOT EXISTS external_films (
    id SERIAL PRIMARY KEY,
    tmdb_id INTEGER NOT NULL,
    handling VARCHAR(16) NOT NULL DEFAULT 'normal' CHECK (handling IN ('normal', 'ai_off')),
    care_note TEXT NULL,
    logline TEXT NULL,
    interview_url TEXT NULL,
    created_at TIMESTAMP DEFAULT now(),
    updated_at TIMESTAMP DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS ix_external_films_tmdb_id ON external_films (tmdb_id);

CREATE TABLE IF NOT EXISTS film_prompts (
    id SERIAL PRIMARY KEY,
    external_film_id INTEGER NOT NULL REFERENCES external_films(id) ON DELETE CASCADE,
    kind VARCHAR(16) NOT NULL CHECK (kind IN ('reflect', 'practice')),
    dimension VARCHAR(16) NOT NULL CHECK (dimension IN ('self', 'neighbor', 'world')),
    position INTEGER NOT NULL DEFAULT 0,
    title TEXT NULL,
    content TEXT NULL,
    steps TEXT NULL,
    tips TEXT NULL,
    created_at TIMESTAMP DEFAULT now(),
    updated_at TIMESTAMP DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_film_prompts_external_film_id ON film_prompts (external_film_id);

CREATE TABLE IF NOT EXISTS film_feedback (
    id SERIAL PRIMARY KEY,
    external_film_id INTEGER NULL REFERENCES external_films(id) ON DELETE SET NULL,
    tmdb_id INTEGER NULL,
    film_title VARCHAR NULL,
    type VARCHAR(16) NOT NULL CHECK (type IN ('something_off', 'not_found')),
    message TEXT NULL,
    film_year_typed VARCHAR(16) NULL,
    email VARCHAR(254) NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'reviewed', 'resolved')),
    created_at TIMESTAMP DEFAULT now()
);

CREATE TABLE IF NOT EXISTS site_settings (
    key VARCHAR(64) PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TIMESTAMP DEFAULT now()
);

CREATE TABLE IF NOT EXISTS film_guides (
    id SERIAL PRIMARY KEY,
    external_film_id INTEGER NOT NULL REFERENCES external_films(id) ON DELETE CASCADE,
    status VARCHAR(24) NOT NULL DEFAULT 'none' CHECK (status IN (
        'none', 'generating', 'published', 'universal_only', 'held', 'confirmed_harmful', 'excluded', 'failed')),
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
        'visit', 'restore', 'clear', 'cli', 'admin')),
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
ALTER TABLE section_feedback ADD COLUMN IF NOT EXISTS tmdb_id INTEGER NULL;

-- Universal's Self practice, as the doc words it now. Only where LGN hasn't changed it.
UPDATE guide_texts
SET value = E'Think of something this film reminded you that you care about. Take one step toward it this week.\n'
         || E'If the film made you feel how quickly life moves, leave your phone in another room for one evening.\n'
         || E'If it reminded you of something you used to love, make time for it this week.\n'
         || E'If someone’s courage stayed with you, try one thing you’ve been hesitant to start.',
    updated_at = now()
WHERE key = 'practice_self'
  AND value = E'Think of something this film reminded you that you care about. Take one small step toward it this week.\n'
           || E'If the film made you feel how quickly life moves, leave your phone in another room for one evening.\n'
           || E'If it reminded you of something you used to love, make time for it this week.\n'
           || E'If a character’s courage stayed with you, try one thing you’ve been hesitant to start.';
