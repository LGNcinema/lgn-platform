-- The Privacy, Terms & Accessibility page (Figma "PRIVACY, TERMS,
-- ACCESSIBILITY", 2026-11-28), edited with the About pages. Three more
-- about_sections pages:
--   legal          the intro (a section with no heading), then Privacy, Terms
--                  and Accessibility (each a dropdown)
--   legal-contact  the left column under the title
--   legal-note     the grey small print under it
--
-- Seeded with the frame's copy ([accessibility contact email] stays until
-- there's an address) and added to the published snapshot, so the page shows
-- at once with today's "Last updated"; nothing else published changes.
-- Additive only, so it is safe to run before the code that uses it is
-- deployed (the old code ignores pages it doesn't know).

ALTER TABLE about_sections DROP CONSTRAINT IF EXISTS about_sections_page_check;
ALTER TABLE about_sections ADD CONSTRAINT about_sections_page_check
    CHECK (page IN ('life-numbers', 'lgn-cinema', 'faqs', 'credits', 'legal', 'legal-contact', 'legal-note'));

INSERT INTO about_sections (page, heading, body, position)
SELECT v.page, v.heading, v.body, v.position
FROM (VALUES
    ('legal', NULL,
     'The short version of how LGN Cinema works, what we ask of you, and how we keep the site open to everyone. The full details are linked in each section.',
     1),
    ('legal', 'Privacy',
     E'LGN Cinema is run by Life is Greater than Numbers, a nonprofit. We collect as little as we can, and we never sell what we collect.\n\n'
     || E'**Your reflections are private.** What you write in a guide stays on your screen. We never see it, and nothing you write there is saved.\n\n'
     || E'**There’s no sign-in.** You can use every guide without an account.\n\n'
     || E'**We only collect what you choose to give us:** a story you share on the Storyboard, an email address if you’d like updates, a donation, or a message you send us.\n\n'
     || E'**Donations are handled securely** by Givebutter and Stripe. We never see or store your card details.\n\n'
     || E'**You can ask us to remove anything you’ve shared,** at any time.',
     2),
    ('legal', 'Terms',
     E'By using LGN Cinema, you agree to these terms.\n\n'
     || E'**Use it freely and kindly.** Every guide is free, for personal reflection, with friends, or with a group.\n\n'
     || E'**What you share stays yours.** When you post to the Storyboard or add to a guide, you keep ownership and give us permission to show it on LGN Cinema. We review everything before it appears.\n\n'
     || E'**Be kind and respectful.** No harassment, hate, or private details about others, and only share photos you took, with permission from anyone in them.\n\n'
     || E'**Films belong to their makers.** We’re not affiliated with the films in the Library unless a guide is marked LGN + Filmmaker.\n\n'
     || E'**Guides are a place for reflection, not professional advice.** If a film brings up something hard, find support anytime through “Need support?”',
     3),
    ('legal', 'Accessibility',
     E'LGN Cinema is for everyone. We aim to meet the Web Content Accessibility Guidelines (WCAG) 2.2 at Level AA, and we keep improving.\n\n'
     || E'- Captions on every LGN film and video.\n'
     || E'- Text descriptions for images, for screen readers.\n'
     || E'- Keyboard navigation throughout every guide.\n'
     || E'- Readable design, with strong contrast and support for light and dark modes.\n'
     || E'- No time limits. Nothing on the site rushes you.\n\n'
     || E'If anything gets in your way, please tell us at [accessibility contact email], and we’ll work to fix it.',
     4),
    ('legal-contact', NULL,
     E'Questions about any of this?\nWe’re glad to help.\n\n'
     || E'Life is Greater than Numbers\n1950 W Corporate Way, STE 31556\nAnaheim, CA 92801\n\n'
     || E'[info@lgncinema.org](mailto:info@lgncinema.org)',
     1),
    ('legal-note', NULL,
     'Film information provided by TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.',
     1)
) AS v(page, heading, body, position)
WHERE NOT EXISTS (SELECT 1 FROM about_sections WHERE page IN ('legal', 'legal-contact', 'legal-note'));

-- The snapshot's sections in the order the working copy lists them (page,
-- position, id), so the admin doesn't see a difference that isn't there.
UPDATE about_published
SET content = jsonb_set(
        jsonb_set(
            content::jsonb,
            '{sections}',
            (
                SELECT COALESCE(jsonb_agg(s ORDER BY s ->> 'page', (s ->> 'position')::int, (s ->> 'id')::int), '[]'::jsonb)
                FROM (
                    SELECT jsonb_array_elements(COALESCE(content::jsonb -> 'sections', '[]'::jsonb)) AS s
                    UNION ALL
                    SELECT jsonb_build_object(
                        'id', id, 'page', page, 'heading', heading, 'body', body, 'position', position
                    )
                    FROM about_sections
                    WHERE page IN ('legal', 'legal-contact', 'legal-note')
                ) AS all_sections
            )
        ),
        '{legal_updated_at}',
        to_jsonb(now() AT TIME ZONE 'UTC')
    )::text
WHERE id = 1
  AND NOT (content::jsonb ? 'legal_updated_at');
