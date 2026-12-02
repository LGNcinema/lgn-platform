-- The pages of their own become editable in the admin's Site pages
-- (2026-11-29): For filmmakers' text and "A witness through time".
--
-- guide_texts (the site's shared texts)
--   filmmakers_intro  For filmmakers: the paragraph above the form
--   filmmakers_side   For filmmakers: the left column under the title
--   witness_intro     A witness through time: the line beside the title
-- witness_entries     A witness through time's quotes: the era (one of the
--                     page's eight), when recorded, the source, the quote and
--                     its tag, in `position` order within the era.
--
-- Seeded with the copy the pages showed until now. Additive only, so it is
-- safe to run before the code that uses it is deployed.

INSERT INTO guide_texts (key, value) VALUES
    ('filmmakers_intro',
     'Every film in the Library has a guide for reflection and practice. If you made one of these films, we would love for you to claim its guide and shape it with us. A guide shaped with its makers is the truest one we can offer.'),
    ('filmmakers_side',
     E'LGN Presents is chosen by our team, and we aren’t taking formal submissions yet.\n\n'
     || E'If you’d like us to know about your short film, email [films@lgncinema.org](mailto:films@lgncinema.org).\n\n'
     || E'We watch what we can, though we can’t promise a reply to everyone.'),
    ('witness_intro', E'A chronological chorus affirming that\nLife > Numbers')
ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS witness_entries (
    id SERIAL PRIMARY KEY,
    era VARCHAR(64) NOT NULL CHECK (era IN (
        'Before The Common Era', '1st-6th Centuries', 'Medieval & Early Renaissance',
        '17th-18th Centuries (Early Modern)', '19th Century', 'Early-Mid 20th Century',
        'Late 20th Century', '21st Century')),
    recorded TEXT NULL,
    source TEXT NOT NULL,
    quote TEXT NOT NULL,
    tag TEXT NULL,
    position INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_witness_entries_era ON witness_entries (era, position, id);

INSERT INTO witness_entries (era, recorded, source, quote, tag, position)
SELECT v.era, v.recorded, v.source, v.quote, v.tag, v.position
FROM (VALUES
    ('Before The Common Era', 'c. 2000 BCE', 'Ancient Sumerian Proverb',
     '“Although the number of unhappy days is endless, life is better than death.”', 'Life > Odds', 1),
    ('Before The Common Era', 'c. 6th–3rd c. BCE', 'Katha Upanishad',
     '“When the five senses and the mind are still… then begins the highest path.”', 'Life > Tech', 2),
    ('Before The Common Era', '4th c. BCE', 'Tao Te Ching',
     '“The way that can be told is not the eternal way.”', 'Life > Data', 3),
    ('Before The Common Era', '4th c. BCE', 'Aristotle, Metaphysics I.2',
     '“It is owing to their wonder that men both now begin and at first began to philosophize.”', 'Life > Quantifiable', 4),
    ('Before The Common Era', '2nd–1st c. BCE', 'Bhagavad Gita',
     '“For the soul there is neither birth nor death at any time.” (2:20)', 'Life > Age', 5),
    ('Before The Common Era', '3rd c. BCE', 'Ecclesiastes',
     '“He has made everything beautiful in its time… He has also set eternity in the human heart…” (3:11)', 'Life > Speed', 6),
    ('Before The Common Era', NULL, 'Proverbs 3:15',
     '“She [wisdom] is more precious than rubies; nothing you desire can compare with her.”', 'Life > Money', 7),
    ('Before The Common Era', '3rd–1st c. BCE', 'Dhammapada',
     '“Health is the greatest gift, contentment the greatest wealth, faithfulness the best relationship.”', 'Life > Money', 8),
    ('Before The Common Era', '8th c. BCE', 'Homer, Iliad',
     '“I would rather be a paid servant in a poor man’s house… than king of kings among the dead.”', 'Life > Scores', 9)
) AS v(era, recorded, source, quote, tag, position)
WHERE NOT EXISTS (SELECT 1 FROM witness_entries);
