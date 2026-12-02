-- Guide versions (UX, 2026-11-28). Each story's Reflect and Practice has a
-- version -- AI-started, LGN or Filmmaker (was "LGN + Filmmaker") -- and the
-- site-wide Universal version is always offered beside it; the story page
-- shows the most specific one first, with a dropdown to the other.
--
-- guide_texts   The Universal guide and the text every story shares, one row
--               per key, edited in the admin's Site pages > Universal guide:
--                 reflect_intro / practice_intro  above Self / Neighbor / World
--                 reflect_<dimension>             Universal's question
--                 practice_<dimension>            Universal's practice: the
--                                                 instruction, then one example
--                                                 per line
--                 world_links                     buttons in place of "Add to
--                                                 calendar" on every World
--                                                 practice, "Label | URL" a line
-- capsules.reflect_tier / practice_tier   ai / lgn / filmmaker; existing
--               stories are LGN Presents, so filmmaker.
--
-- Also renames "LGN + Filmmaker" to "Filmmaker" in the About pages' text,
-- draft and published. Additive only, so it is safe to run before the code
-- that uses it is deployed.

CREATE TABLE IF NOT EXISTS guide_texts (
    key VARCHAR(32) PRIMARY KEY,
    value TEXT NOT NULL DEFAULT '',
    updated_at TIMESTAMP DEFAULT now()
);

INSERT INTO guide_texts (key, value) VALUES
    ('reflect_intro',
     E'Some films take time to sink in. If this one is still settling, you might first try writing out what it was about in your own words, or take a walk and come back to this guide later.\n\n'
     || E'Nothing you write is saved by LGN, so write freely, and copy anything you’d like to keep.'),
    ('reflect_self',
     'How did this film move you? What does that tell you about what you care about?'),
    ('reflect_neighbor',
     'Who in this film did you come to understand better as it went on? Who in your life might you try to understand better too?'),
    ('reflect_world',
     'Consider the world this film brought you into. What did you see there that you’d want more of in the world we share? And what did you want to see change?'),
    ('practice_intro',
     E'Try one practice or all three, and make them your own.\n\n'
     || E'If now isn’t the right time, add one to your calendar for later this week.'),
    ('practice_self',
     E'Think of something this film reminded you that you care about. Take one small step toward it this week.\n'
     || E'If the film made you feel how quickly life moves, leave your phone in another room for one evening.\n'
     || E'If it reminded you of something you used to love, make time for it this week.\n'
     || E'If a character’s courage stayed with you, try one thing you’ve been hesitant to start.'),
    ('practice_neighbor',
     E'Think of someone you’d like to understand better. Find a moment this week to really listen to them.\n'
     || E'If someone in the film reminded you of a person in your family, ask them about a part of their life you’ve never heard.\n'
     || E'If the film showed you someone easy to overlook, learn the name of someone you see often but don’t really know.\n'
     || E'If it made you think of someone you’ve drifted from, send them a message to check in.'),
    ('practice_world',
     E'Think of what this film made you hope for in the world we share. Find one effort near you that’s already working toward it, and take a step to join in.\n'
     || E'If it showed the weight of loneliness, find a local group that brings people together, and go once.\n'
     || E'If it made you think about people who are often overlooked, spend an afternoon volunteering with an organization that serves them.\n'
     || E'If it made you think about the stories we tell, support a local storyteller by going to a screening, reading, or open mic.'),
    ('world_links',
     E'Volunteer near you | https://www.idealist.org/en\n'
     || E'Find a local group | https://www.meetup.com/')
ON CONFLICT (key) DO NOTHING;

ALTER TABLE capsules
    ADD COLUMN IF NOT EXISTS reflect_tier VARCHAR(16) NOT NULL DEFAULT 'filmmaker'
        CHECK (reflect_tier IN ('ai', 'lgn', 'filmmaker')),
    ADD COLUMN IF NOT EXISTS practice_tier VARCHAR(16) NOT NULL DEFAULT 'filmmaker'
        CHECK (practice_tier IN ('ai', 'lgn', 'filmmaker'));

UPDATE about_sections
SET body = replace(body, 'LGN + Filmmaker', 'Filmmaker')
WHERE body LIKE '%LGN + Filmmaker%';

UPDATE about_published
SET content = replace(content, 'LGN + Filmmaker', 'Filmmaker')
WHERE content LIKE '%LGN + Filmmaker%';
