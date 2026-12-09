-- People: an optional "Why" after a person's film -- one sentence on why the
-- film moved them, following the year on the same line. Additive only, so it
-- is safe to run before the code that uses it is deployed (older published
-- snapshots simply have no why).

ALTER TABLE people ADD COLUMN IF NOT EXISTS film_why TEXT NULL;
