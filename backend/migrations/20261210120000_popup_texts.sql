-- The popups' text, editable in the admin (Site pages > Popups; Karson,
-- 2026-12), in guide_texts like Invest's. Seeded with the text as it was, so
-- nothing on the site changes when this runs. Buttons, form labels, the
-- guide versions' names and their dots stay in the code.
--
--   popup_wrp_lead             Watch. Reflect. Practice.: the line above the steps
--   popup_wrp_steps            its three steps, a line each
--   popup_presents_lead        How "LGN Presents" works: the opening line
--   popup_presents_body        its paragraphs
--   popup_guides_intro         How these guides are made: above the versions
--   popup_guides_universal     each version's line after its name
--   popup_guides_ai
--   popup_guides_lgn
--   popup_guides_filmmaker
--   popup_guides_outro         below the versions
--   popup_support              Need support?
--   popup_share                Share: the line above the buttons
--   popup_go_further_note      Go further: the note under the links
--   popup_storyboard_terms     Storyboard terms, a line each
--
-- Additive: run before the deploy that reads these.

INSERT INTO guide_texts (key, value) VALUES
    ('popup_wrp_lead',
     'What a film sets in motion tends to stall unless it has somewhere to go. These three steps are that somewhere.'),
    ('popup_wrp_steps',
     E'**Watch.** Look closer. Learn who made the film, why they made it, and how.\n'
     || E'**Reflect.** Look inward. Answer three questions: one about yourself, one about your neighbor, one about the world we share.\n'
     || E'**Practice.** Live it out. Find three ways to carry the film forward: for you, for a neighbor, for the world.'),
    ('popup_presents_lead',
     'Each month, LGN presents one short film for all of us to gather around.'),
    ('popup_presents_body',
     E'**One film, together.** When many of us spend the same month with the same story, we have common ground to stand on. A new film opens on the first Sunday of each month.\n\n'
     || E'**Why short films.** A short can be a whole encounter in under half an hour. That leaves room for what comes next.\n\n'
     || E'**Shaped with the filmmaker.** Every question and practice is written with the people who made the film. It’s the fullest kind of guide we offer (●●●● Filmmaker), and the standard we hope every film in the Library reaches.\n\n'
     || E'**The filmmaker goes first.** In our Beyond the Screen series on YouTube, each filmmaker answers the questions and tries the practices before anyone else does. [Watch the series](https://www.youtube.com/@lgncinema)\n\n'
     || E'Watch whenever you’re ready. Then reflect, practice, and share on the Storyboard if you’d like.'),
    ('popup_guides_intro',
     'Every film in the Library has a guide for reflection and practice. Some guides are a starting point, and some were shaped with the people who made the film. The dots show which.'),
    ('popup_guides_universal', 'Questions that fit any film.'),
    ('popup_guides_ai', 'Questions drafted with AI for this film.'),
    ('popup_guides_lgn', 'Reviewed and shaped by our team.'),
    ('popup_guides_filmmaker', 'Shaped with the film’s makers, as every Monthly Short is.'),
    ('popup_guides_outro',
     E'Our hope is for every film here to be claimed by the people who made it. No one knows a film better than they do, and a guide shaped by its makers is the truest one we can offer.\n\n'
     || E'Unless a guide is marked Filmmaker, LGN isn’t officially affiliated with the film. Our aim is to uplift filmmakers’ work, never to speak on their behalf.'),
    ('popup_support',
     E'Films can bring up a lot, and sometimes more than we expected. If something here has stirred up feelings that are hard to carry, you don’t have to carry them alone.\n\n'
     || E'**Talk to someone you trust.** A friend, a family member, or a counselor is a good place to start.\n\n'
     || E'**In the United States,** you can call or text 988, or chat at [988lifeline.org](https://988lifeline.org), to reach the 988 Suicide & Crisis Lifeline. It’s free and open 24 hours a day.\n\n'
     || E'**Outside the United States,** find free, confidential support in your country at [findahelpline.com](https://findahelpline.com).\n\n'
     || E'**If you or someone else is in immediate danger,** call 911 or your local emergency number.\n\n'
     || E'LGN Cinema is a place for reflection. It isn’t a substitute for professional care.'),
    ('popup_share', 'Send this guide to someone.'),
    ('popup_go_further_note', 'These links take you to independent sites LGN isn’t affiliated with.'),
    ('popup_storyboard_terms',
     E'Your story, and your name, city and photo if you add them, may be shown publicly on the storyboard.\n'
     || E'Every story is reviewed by the LGN team before it appears. We may decline any submission.\n'
     || E'Please only share your own experience, and only upload a photo of yourself.\n'
     || E'Your email is never shown. We use it only to ask about edits to your story.\n'
     || E'Want something taken down later? Contact us and we’ll remove it.')
ON CONFLICT (key) DO NOTHING;
