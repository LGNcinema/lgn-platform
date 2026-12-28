-- A film's guide in the stories' guide system. As a story's, a film's own Reflect and Practice
-- are rows (film_prompts) with a version per kind -- AI-started, LGN or Filmmaker -- and the
-- site-wide Universal guide is always offered beside them. The pipeline's guide is copied into
-- the rows when it publishes, as version ai; LGN edits it there and moves the version up.
--
-- external_films.reflect_tier / practice_tier   ai / lgn / filmmaker. A kind LGN had already
--               written (the rows before this) is lgn.
-- film_prompts  Every published AI-started guide is copied in, for the kinds with no rows yet:
--               a question per circle, and a practice whose first line is the instruction and
--               whose lines after it are the examples (how a story's practice is written).
--
-- Additive, and run before the deploy: the code before it reads only the rows' text. All of it
-- happens once, with the columns: a second run would take the copied guides for LGN's own.

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_name = 'external_films' AND column_name = 'reflect_tier') THEN
        RETURN;
    END IF;

    ALTER TABLE external_films
        ADD COLUMN reflect_tier VARCHAR(16) NOT NULL DEFAULT 'ai'
            CHECK (reflect_tier IN ('ai', 'lgn', 'filmmaker')),
        ADD COLUMN practice_tier VARCHAR(16) NOT NULL DEFAULT 'ai'
            CHECK (practice_tier IN ('ai', 'lgn', 'filmmaker'));

    UPDATE external_films e SET reflect_tier = 'lgn'
    WHERE EXISTS (SELECT 1 FROM film_prompts p WHERE p.external_film_id = e.id AND p.kind = 'reflect');

    UPDATE external_films e SET practice_tier = 'lgn'
    WHERE EXISTS (SELECT 1 FROM film_prompts p WHERE p.external_film_id = e.id AND p.kind = 'practice');

    WITH guides AS (
        SELECT g.external_film_id AS film_id, g.guide -> 'circles' AS circles
        FROM film_guides g
        WHERE g.status = 'published' AND (g.guide ->> 'generate') = 'true'
    ),
    circles (dimension) AS (VALUES ('self'), ('neighbor'), ('world'))
    INSERT INTO film_prompts (external_film_id, kind, dimension, position, title, content, steps, tips)
    SELECT g.film_id, 'reflect', c.dimension, 1, initcap(c.dimension) || ' question',
           g.circles -> c.dimension ->> 'reflect', NULL, NULL
    FROM guides g CROSS JOIN circles c
    WHERE NOT EXISTS (SELECT 1 FROM film_prompts p WHERE p.external_film_id = g.film_id AND p.kind = 'reflect')
    UNION ALL
    SELECT g.film_id, 'practice', c.dimension, 1, initcap(c.dimension) || ' practice', NULL,
           concat_ws(E'\n', g.circles -> c.dimension ->> 'practice',
                     (SELECT string_agg(e.value ->> 'text', E'\n' ORDER BY e.ordinality)
                      FROM jsonb_array_elements(g.circles -> c.dimension -> 'examples') WITH ORDINALITY AS e)),
           NULL
    FROM guides g CROSS JOIN circles c
    WHERE NOT EXISTS (SELECT 1 FROM film_prompts p WHERE p.external_film_id = g.film_id AND p.kind = 'practice');
END $$;
