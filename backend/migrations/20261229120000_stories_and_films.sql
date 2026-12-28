-- Stories and films in one admin (Karson and Justin, 2026-12-28): a Go Beyond film gets the
-- stories' tabs and settings, and both are listed, searched and tagged together.
--
-- capsules.tmdb_id          The story's film on TMDB, when it is there (Lightpoles isn't). That
--                           film's Go Beyond page and search result become the story, so nothing
--                           is listed twice. One story per TMDB film.
-- capsules.guide_off,
-- external_films.guide_off  The story's or film's own guide is off: the page shows the Universal
--                           guide only (a quick way to take a guide down; nothing is deleted).
--                           For a film it also means none is generated. Replaces
--                           external_films.handling ('ai_off', which hid AI-started sections only).
-- capsules.care_note_shown,
-- capsules.care_note        A note of care at the top of the story's page, in LGN's words or the
--                           standard ones. Films had the wording already (external_films.care_note).
-- external_films.care_note_shown
--                           The same for a film: true / false, or NULL for automatic (shown when
--                           research rated the film's weight significant or heavy).
-- external_films.title, year, title_checked_at
--                           The film's TMDB title and year, so the admin's lists load without a
--                           TMDB call per film. Refreshed from TMDB as the film is visited and
--                           listed, never kept longer than TMDB's terms allow (six months).
-- external_films.bts_filmmaker, bts_intention, bts_process
--                           Behind the film, written by LGN. Empty: the page shows TMDB's director
--                           and "in progress", as before.
-- filmmaker_requests.tmdb_id  The film a request is about, chosen from the film search.
-- storyboard_submissions.tmdb_id
--                           The TMDB film a story is about, when it isn't one of LGN's: every Go Beyond
--                           film's page shows its own posts (Karson, 2026-12-28).
-- film_guides.storyboard_enabled  Dropped: every film has its Storyboard now, so there is nothing to
--                           switch on (this branch's table; production's code never read it).
--
-- external_films.handling is dropped in the same step: no deployed code but this branch's reads
-- it (production's code has no external_films at all), so it is safe before the deploy.

ALTER TABLE capsules
    ADD COLUMN IF NOT EXISTS tmdb_id INTEGER NULL,
    ADD COLUMN IF NOT EXISTS guide_off BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS care_note_shown BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS care_note TEXT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS ux_capsules_tmdb_id ON capsules (tmdb_id) WHERE tmdb_id IS NOT NULL;

ALTER TABLE external_films
    ADD COLUMN IF NOT EXISTS guide_off BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS care_note_shown BOOLEAN NULL,
    ADD COLUMN IF NOT EXISTS title TEXT NULL,
    ADD COLUMN IF NOT EXISTS year INTEGER NULL,
    ADD COLUMN IF NOT EXISTS title_checked_at TIMESTAMP NULL,
    ADD COLUMN IF NOT EXISTS bts_filmmaker TEXT NULL,
    ADD COLUMN IF NOT EXISTS bts_intention TEXT NULL,
    ADD COLUMN IF NOT EXISTS bts_process TEXT NULL;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_name = 'external_films' AND column_name = 'handling') THEN
        UPDATE external_films SET guide_off = TRUE WHERE handling = 'ai_off';
        ALTER TABLE external_films DROP COLUMN handling;
    END IF;
END $$;

ALTER TABLE filmmaker_requests ADD COLUMN IF NOT EXISTS tmdb_id INTEGER NULL;

ALTER TABLE storyboard_submissions ADD COLUMN IF NOT EXISTS tmdb_id INTEGER NULL;
CREATE INDEX IF NOT EXISTS ix_storyboard_submissions_tmdb_id ON storyboard_submissions (tmdb_id);

ALTER TABLE film_guides DROP COLUMN IF EXISTS storyboard_enabled;
