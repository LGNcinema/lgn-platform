-- UX, 2026-12: LGN's own giving form sits inside Invest's Give row and the
-- footer's popup, with this one line above it in place of the row's list.
-- Its "Continue" opens LGN's Givebutter campaign (give_url).
-- Changes text only; run with the deploy.

UPDATE guide_texts
SET value = 'LGN Cinema is free and always will be. If it has helped you, help keep it running.'
WHERE key = 'invest_give';

INSERT INTO guide_texts (key, value) VALUES
  ('give_url', 'https://givebutter.com/lgn-give-wbal5y')
ON CONFLICT (key) DO NOTHING;
