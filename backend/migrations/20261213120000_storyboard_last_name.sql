-- Justin, 2026-12: the Storyboard form splits its name into "First name"
-- (shown with the story, as author_name always was) and "Last name (only
-- seen by LGN)", required with the monthly email, which Givebutter needs.
-- Never public. Additive: run before the deploy.

ALTER TABLE storyboard_submissions ADD COLUMN IF NOT EXISTS author_last_name VARCHAR(60);
