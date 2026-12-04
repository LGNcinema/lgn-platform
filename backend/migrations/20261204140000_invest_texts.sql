-- Invest's text, editable in the admin (Site pages > Invest; Karson, 2026-12),
-- in guide_texts like For filmmakers'. Seeded with the page's text as it was.
-- The row titles (Build / Share / Give) and their buttons stay in the code.
--
--   invest_intro   above Build / Share / Give (two paragraphs: one line on
--                  desktop, a blank line between them on phones)
--   invest_build   Build's text   (a "- " line per bullet)
--   invest_share   Share's text
--   invest_give    Give's text
--   invest_side    the giving details beside it
--   invest_small   the small print under them
--
-- Additive: run before the deploy that reads these.

INSERT INTO guide_texts (key, value) VALUES
    ('invest_intro',
     E'LGN Cinema is free for everyone, and it grows through the people who use it.\n\n'
     || E'There are three ways to invest in the LGN vision. However you invest, thank you.'),
    ('invest_build',
     E'Help grow the Library. On any film’s guide, you can:\n\n'
     || E'- Suggest a question or practice for that film, to help others take it beyond the screen.\n'
     || E'- Share what you know about who made the film, why they made it, and how.\n'
     || E'- Claim the guide, if you made the film.'),
    ('invest_share',
     E'Bring someone along. You can:\n\n'
     || E'- Send a film’s guide to someone who came to mind while you watched.\n'
     || E'- Go through a guide together with a friend, family, or group.\n'
     || E'- Add your story to the Storyboard, so others can see where a film led you.'),
    ('invest_give',
     E'Numbers are powerful tools. Here’s one way to put them to work for good. Your gift:\n\n'
     || E'- Keeps LGN Cinema free for everyone.\n'
     || E'- Placeholder: what donations make possible, such as licensing films or paying filmmakers.\n'
     || E'- Placeholder: a second specific use.'),
    ('invest_side',
     E'Gifts to Life is Greater than Numbers, Inc. are charitable contributions.\n\n'
     || E'501(c)(3) EIN: 33-2376438.\n\n'
     || E'To give by check or in another way, contact [invest@lgncinema.org](mailto:invest@lgncinema.org).'),
    ('invest_small',
     'As a registered 501(c)(3), donations to Life is Greater than Numbers, Inc. are tax-deductible to the fullest '
     || 'extent allowed by law. Charitable disclosure & state registration info will be added here as we complete '
     || 'our national registration process. This page is not intended as a solicitation in jurisdictions where Life is '
     || 'Greater than Numbers, Inc. is not yet registered or exempt from registration.')
ON CONFLICT (key) DO NOTHING;
