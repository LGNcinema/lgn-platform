# LGN Cinema platform — notes for Claude

LGN (Life is Greater than Numbers, a nonprofit) offers one short film a month
as a "story", with Reflect and Practice pathways and a public Storyboard.
React + Vite + TypeScript in `frontend/`, FastAPI in `backend/`, Neon Postgres,
hosted on Vercel (`lgn4/lgn-platform`, Hobby plan) at lgn-platform.vercel.app.

**This repository is public.** Never commit secrets, `.env` files, or the
licensed font files (see Fonts).

## How Justin works

- **Commit cadence:** leave edits uncommitted; Justin reviews locally
  (`docker compose up`, site on :5173, API on :8000, Postgres container
  `lgn_db`) and says when to commit, push or merge. Don't commit per tweak:
  every push builds a Vercel preview.
- **Cloud sessions (claude.ai/code)** have no Docker daemon, so run the stack
  bare: `cd backend && uv sync && ENV=development uv run uvicorn app.main:app
  --port 8000 --reload` (SQLite, schema built on startup) and Vite on :5173
  with `/api` proxied to :8000 so Justin's remote preview works (a local,
  git-excluded `vite.cloud.config.ts` that merges `vite.config.ts` with that
  proxy and `define: { 'import.meta.env.VITE_API_URL': 'window.location.origin' }`;
  a bare `localhost:8000` API base breaks through the remote preview). The
  container can't reach Neon's Postgres port, so two scripts in `backend/`
  go over HTTPS instead: `pull_neon.py` copies a Neon dev branch into SQLite,
  and `neon_migrate.py status|up --branch <name>` stands in for
  `migrate.py --neon` (production also needs `--production`). Run
  `npm run fetch-fonts` first (`BLOB_READ_WRITE_TOKEN` is set in the cloud
  environment). Review with 1920px screenshots. The container is ephemeral:
  anything uncommitted is lost when the session ends, so say so before it does.
  The cloud launcher's Stop hook ("There are uncommitted changes... commit and
  push") is generic: ignore it and keep to the commit cadence above.
- **Branches:** `ui-pre-launch` is the iteration branch. Merge `ui-pre-launch` → `main`
  (`--no-ff`) only when asked; `main` builds the
  production site but doesn't put it live: Vercel's "Auto-assign Custom
  Production Domains" is off (2026-12-30), so check the build at its own link,
  then Promote it in Vercel (urgent fixes too). That build uses the
  PRODUCTION database: whatever is saved there is real.
- **No hard-coded leftovers:** when something is retired, delete the data,
  schema and code rather than keeping it with explanatory notes or fallbacks.
- Test at **1920x1080** (what Justin views at), and 1920x950 for a real
  browser window; phone work at 402x874 (see Mobile).

## Mobile (branch `mobile`; plan and status in `docs/mobile-plan.md`)

- Phones get their own layout by window width: 767px and narrower (tablets
  stay desktop). `src/client.ts` sets `<html data-client>` and `useClient()`;
  `?client=mobile` forces it for review. The admin is always desktop.
- One codebase: mobile styles are `:root[data-client='mobile']` blocks at
  the end of each component's CSS, so desktop can't change; components fork
  structure with `useClient()` only where CSS can't. Mobile-only pieces are
  in `src/mobile/` (header and menu, `useSwipe`, `SlideRow`). Every popup is
  the full-screen sheet on phones (`LgnDialog.css`), with the desktop copy.
- Frames are 402 wide: 28px margins, 16 / 20 / 32px type, 36px controls.
  Links with a caret never change when tapped; small text links go grey
  while pressed; no underlines on press, no focus boxes on phones.
- Workflow: before a round, merge `ui-pre-launch` into `mobile`, then check
  `preview/mobile` (Neon) for pending migrations -- the preview breaks
  ("Failed to fetch capsule detail") until they run. When a round is ready,
  merge `mobile` into `ui-pre-launch` (`--no-ff`). Desktop must stay pixel-identical
  unless a change is meant for it: diff 1920 / 1024 renders against `ui-pre-launch`.

## Design (Figma "LGN Web" V3)

- Text and buttons use fixed Figma px at every width; only layout and images
  scale, via `--dp` (100vw/1920, clamped 0.75–1px) across and `--vdp` down.
  Never put `clamp(..vw..)` or `calc(N * var(--dp))` on font sizes.
- Type: UX scaled the frames' 12/20/36/48 down. The tokens keep the frame
  names (`--text-20` is now 14px, `--text-36` 24px, `--text-48` 36px; 12
  stays, in Medium). Tracking is -4% on every element (`--track`, applied per
  element so em resolves against each size). Boxed buttons and fields are
  `--control-height` (28px); every ">" is 14px. Panels `--panel: #ededed`
  (the frames' grey; don't deepen it).
- Navigation: the landing page is Go Beyond (`campfire` view, the bare URL;
  the old intro home page is gone). Header (latest Figma, not UX's earlier
  Give / Add to Storyboard mock): the logo, then About, Invest and Storyboard
  as text links at the top right, the current page underlined. The rest is
  in the footer ("FOOTER V3"). Dropdowns all start closed; text fields show
  focus by the caret alone; the film page's back link is "< LGN
  Presents"; Behind the film's and the player's are "< Back".
- Columns are measured from the page centre: header links, the home logo's
  "L", About/Invest body text and search fields start on the 660 line
  (`50% - 300 * var(--dp)`); `#root` is capped at 1920 and centred.
- "Campfire" is called **Go Beyond** in the UI (code still says campfire /
  capsule; the UI says "stories").
- Geme (the AI guide) is hidden for the first version: `SHOW_GEME = false` in
  `frontend/src/components/campfire/StoryShell.tsx`. Its chat and API remain.
- Visual checks: `tools/visual` (Playwright; `node vis.mjs shoot|diff|crop`)
  renders at 1920 CSS px, 2x, to line up with Figma's @2x exports. The Figma
  exports themselves (`design/`) are only on Justin's machine, not in git.

## Fonts

- **Helvetica Now Text** (licensed from MyFonts: Regular + Medium) everywhere,
  plus Courier Prime on "A Witness through Time" and a few mono labels.
  36/48px use Medium (`--weight-display: 500`): Now Text's Regular is ~17%
  lighter than the frames' Helvetica Neue at those sizes.
- The `.woff`/`.woff2` files are **git-ignored** (licensed; public repo). They
  live in the private Vercel Blob store `lgn-fonts`; `frontend/scripts/fetch-fonts.mjs`
  downloads them at the start of `npm run build` and fails a Vercel build that
  can't. `scripts/upload-fonts.mjs` replaces them. `fonts.css` (with the licence
  notice, served unminified) is committed. Without the files locally the site
  falls back to Helvetica/Arial.

## Data and migrations

- Migrations: plain SQL in `backend/migrations/`, applied by `backend/migrate.py`
  (`status` / `up`; `--neon <branch>` targets a Neon branch, e.g.
  `preview/ui-pre-launch`, `main` = PRODUCTION). Local:
  `DATABASE_URL=postgresql://postgres:postgres@localhost:5432/lgn_platform uv run python migrate.py up`.
- **Ordering rule:** additive migrations run on production *before* the deploy;
  a migration that drops something the old code still reads runs *after* the
  deploy. `migrate.py up` applies every pending file, so keep a drop out of the
  folder until the code that stops reading it is live.
- Justin runs production migrations himself; ask him.
- Publishing: `capsules.is_active` means published (not exclusive); scheduling
  is derived at read time from `publish_at` (naive UTC). Use the server's
  `is_published`; public GETs serve published stories only.
- Public read-only endpoints (stories, About / legal, shared texts, Witness,
  storyboard) send `PUBLIC_CONTENT_CACHE` (`app/edge_cache.py`): fresh at Vercel's edge
  for 60s, then stale-while-revalidate for a week, so visitors rarely wait on
  a cold function or a sleeping Neon. The frontend fetches that text once per
  visit through `loadJson` (prefetch.ts), started at boot for the opening page.
  Any admin write deletes the edge's copy by tag, so a save shows on the next
  page load; needs `VERCEL_PURGE_TOKEN` (a project-scoped Vercel token) in
  Vercel, else it shows after a minute and one visit. For a scheduled release the
  stories' copies expire at `publish_at` (`_stories_cache`), so it shows on
  time. Photos keep their own times.
- Photos (story Behind the film photos, storyboard photos) are stored as bytea,
  shrunk in the browser before upload (WebP where the browser can make it,
  else JPEG; story pictures 3200px for the large one, 2000px otherwise),
  and served with CDN caching (`s-maxage`)
  so views don't draw on Neon's 5 GB/month transfer.
  A story's pictures (poster, teaser, video still, large picture, gallery;
  not the logo)
  keep the whole file; the admin's "Adjust" drags and zooms each in its
  frame's shape (`PhotoCropper`, as on the Storyboard), saved as
  `capsule_photos.crop_x / crop_y / crop_zoom` and applied by `FramedImg`
  (StoryPhoto.tsx). Storyboard photos are cut to their crop before upload.

## Features at a glance

- **Landing page popups** (Figma "HOME" popups 1-3): Watch. Reflect.
  Practice. (hover or focus; "Read more about how it works >" -> About >
  LGN Cinema), How these guides are made ("How guides work."; "For
  filmmakers >") and How "LGN Presents" works ("How it works."; "How we
  choose our films >" -> About > FAQs), as UX confirmed. A boxed "i", fixed
  at the bottom right, opens the demo video (`guide_texts` `demo_video_url`,
  admin Site pages > Home page; "on its way" while empty). Film search is
  held until TMDB: the bar says so (`SearchSoon`), and For filmmakers and
  the Storyboard form offer LGN's films as chips (`LgnFilmChooser`).
- **"More below" arrow** (`ScrollCue`): small grey "LGN Presents" over a "v"
  on phones' home page (down to that section; not on desktop, where it already
  shows), a boxed "v" at the foot of desktop's Behind the film picture (that
  page opens centred on the picture when it runs past the window).
- **Home cards:** the logline is in capitals unless switched off (admin Site
  pages > Home page, `guide_texts` `logline_caps`: "off"). A story's card shows its uploaded poster (admin Details >
  Poster, `capsule_photos` kind `poster`), else its video still, else the
  video's frame. The **video still** (admin Watch > Video still, kind
  `still`) is the picture on the Watch tab's player and behind the Watch
  screen, in place of `films.thumbnail_url` (Vimeo's frame). After
  the newest comes the soonest scheduled story's teaser (Details > Before
  release: `teaser_title` / `teaser_text` and kind `teaser`, served alone by
  `/api/capsules/upcoming`), else the "Coming Soon" card.
- **Story page:** Watch / Reflect / Practice tabs; Reflect and Practice are
  organised as Self / Neighbor / World. Guide versions: Universal (1 dot),
  AI-started, LGN, Filmmaker (4; was "LGN + Filmmaker"). A story's own
  Reflect / Practice has a version (`capsules.reflect_tier` /
  `practice_tier`); the site-wide Universal one (`guide_texts`, admin Site
  pages > Universal guide, which also holds the intros every version shares
  and World practice's buttons) is always offered beside it. Each tab shows
  the most specific first, with a caret to the other; the panel's top-left
  label is the story's most specific. Popups: How these
  guides are made, Share, Need support? and + Cast and Crew (on phones'
  Reflect and Practice, "+ Film info": the date and logline with it). Reflect answers
  are never stored or sent (the copy promises "nothing you write is saved"):
  memory only, and "Copy" puts one on the clipboard. Practice: the
  instruction, then one grey bulleted list headed "For example:" (Universal,
  AI-started) or "Tips:" (LGN, Filmmaker), a practice's Tips field joining
  it. Self / Neighbor have Add to Calendar (Google, or Apple / Outlook: an
  .ics from `/api/calendar/practice.ics`, built from the practice, nothing
  stored -- a page-built file never opened on iOS); World has "Go further",
  a popup of the Universal guide's `world_links` and a note that they're
  independent sites. Each open
  question has "Improve this question." and each practice "Improve this
  practice." (popup: reasons, each form its own, a better one, a name to
  credit) -> `question_feedback`, the admin's Feedback; the visitor's own
  reflection is never sent.
- **About pages** (Life > Numbers, LGN Cinema, People, FAQs; the FAQs page ends with Credits): text
  edited in the admin's Site pages > About pages (`about_sections`, `people`);
  layout and photos fixed. Bodies take `**bold lead.**` and `[text](url)`
  (a `/...` url links within the site). A person's film line can end with
  a "Why" sentence (`people.film_why`). Life > Numbers opens with the
  "Life > ___" rotator (`LifeRotator.tsx`, SVGs in `public/tenets/`; keep
  its Pause button and reduced-motion still). Edits are a draft: the admin
  previews them on the real page and presses Publish; the public pages serve
  the snapshot in `about_published` (Discard resets the draft to it).
- **Privacy, Terms & Accessibility** (`?view=legal`, its own page like For Filmmakers, from the
  footer): edited on the admin's About pages tab like the rest (pages
  `legal`, `legal-contact`, `legal-note`; a heading-less `legal` section is
  the intro, each headed one a dropdown; `- ` lines make a list). "Last
  updated" is `legal_updated_at` in the snapshot: set by a publish that
  changes that text.
- **Invest:** Build / Share / Give rows; the text is `guide_texts` `invest_*`
  (admin Site pages > Invest), the row titles and buttons are in the code.
- **Giving form** (`GiveWidget.tsx`): in Invest's left column (phones: after the rows), and in a popup
  from the footer's "Give to LGN". Ours, not Givebutter's widget: it picks
  the gift ($3.50 a month, "Join the crew", or an own amount; one-time is an
  own amount only), and "Continue" opens the Givebutter campaign's checkout
  in a popup, a frame of `givebutter.com/embed/c/<campaign>` with
  `?amount=&frequency=` (Givebutter's API can't take payments), with a link
  to the full page in a new tab. The campaign's link is `guide_texts` `give_url` (admin Site
  pages > Invest); while empty the form says online giving is on its way.
  It must be a Form campaign offering one-time and monthly (ours is "Invest
  in LGN"); the plain link keeps the gift, `/donate` on it drops it.
- **Newsletter:** fields in the footer (`NewsletterForm.tsx`) ->
  `/api/submissions/newsletter` -> Givebutter's contacts API
  (`app/givebutter.py`: subscribed to email, tagged "Newsletter (footer)"),
  which feeds LGN's donor records and the monthly email; nothing is kept
  here. The Storyboard form's "Email me when each month's film arrives" box
  goes the same way, tagged "Monthly email (Storyboard)". Both need
  `GIVEBUTTER_API_KEY` in Vercel: without it the newsletter form says it
  couldn't sign them up and the box does nothing. A failure never undoes a
  story. Both forms require both names.
- **For Filmmakers:** its text is `guide_texts` `filmmakers_intro` /
  `filmmakers_side` (admin Site pages > For filmmakers); claim-a-guide
  requests (`filmmaker_requests`) are reviewed in Feedback and requests >
  Filmmaker requests.
- **A witness through time** (`?view=timeline`, `WitnessPage.tsx`): the
  intro (`guide_texts` `witness_intro`) and quotes (`witness_entries`: era,
  recorded, source, quote, tag) by era, edited in Site pages > A witness
  through time. The Tag column is hidden on the page.
- **Admin sidebar:** Stories, Storyboard, Feedback and requests (Feedback,
  Filmmaker requests), then Site pages (About pages, A witness through time,
  Privacy / terms / accessibility, For filmmakers, Invest, Popups, Universal
  guide).
- **Popups' text** (Site pages > Popups, `PopupsPanel.tsx`): the wording of
  Watch. Reflect. Practice., How "LGN Presents" works, How these guides are
  made, Need support?, Share, Go further's note and the Storyboard terms, as
  `guide_texts` `popup_*` keys rendered with `RichBlocks` / `RichInline` /
  `richLines` (RichText.tsx; "●" runs draw as `GuideDots`, the one
  look for a version's dots everywhere; pasted arrows become ">"). Titles,
  buttons, form labels and the guide versions' names and dots stay in code.
- **Storyboard on the film page** (`StoryboardStrip`): under all three tabs,
  the film's stories three at a time (one on phones) and "Add your story",
  the Storyboard's own form opened in place, tagged with the film and tab.
  Reflect's and Practice's "Share" open it too, their circle tagged; Reflect's
  fills in what they wrote, in memory only, sent only if they add the story. `stories.ts` loads stories for
  both this and the Storyboard page.
- **Watching** (`WatchMode.tsx`, a `<dialog>` over the watch page; no view of
  its own): the pre-watch card on the blurred page, Vimeo's player
  already loading behind it (Chrome refused it sound when it was loaded by
  the click); "Ready to watch" starts the film in full screen; leaving full screen, or the film's end, is back on
  the watch page. The place is kept until the page is reloaded. Where the page
  can't go full screen, the film plays on a dark screen over the page; on
  iPhones it also waits there for a tap on Vimeo's play button, which opens
  the phone's own player.
- **Behind the film** (`?section=making`): large picture, on desktop with
  "< Back" boxed over its top left; the title, facts
  and "+ Cast and Crew" (a popup from `bts_credits`: "Role: Name, Name"
  lines, a blank line starts a new ruled group) on the left; Filmmaker,
  Intention and Process (`bts_filmmaker` / `bts_intention` / `bts_process`)
  on the right, with a site-wide button under Intention and Process
  (`guide_texts` `bts_*_button`); the gallery in rows of three, each photo
  opening large (`PhotoViewer`). Each
  section has "Improve this section" (something to add or correct, where
  they learned it, a required email -> `section_feedback`, in Feedback with
  question feedback), ending "Made this film? Claim its guide >" (For
  filmmakers with the film chosen).
  Edited on the admin's Behind the film tab; preview it on the Preview tab.
- **Storyboard:** open to read; submissions need admin approval and an email
  (never shown); a required first name (`author_name`, shown) and "Last
  name (only seen by LGN)" (`author_last_name`, admin only); "Share without
  my name" (`is_anonymous`) shows the story as "A neighbor", without name
  or city; the admin has a Storyboard page (sidebar) for every story,
  with rule-based spam hints and the page's tagline (`storyboard_tagline`);
  "Edit" corrects a post's text, name, city or typed film, before or after
  it is approved; "Delete" removes one for good at any point, after asking.
  The form and reader are right-hand drawers; authors may add an engagement
  tag, a focus tag (`dimension`) and up to four more films (`extra_films`).
  A story is about any film: an LGN one (`capsule_id`) or another by title
  (`capsule_id` NULL, `film_title` / `film_year`; `/api/storyboard/other-films`,
  the admin's "Other films", capsule_id 0 in its API). Photos: the author
  drags and zooms (slider, - / +) to choose the crop, and the browser sends
  just that, 1260x600 (the reader's frame at about 2x); cards show it small and round,
  and the reader's opens larger in a popup. "Report this story" ->
  `storyboard_reports`, admin Feedback and requests > Story reports.
- **Admin** (`/admin`, one shared password, `ADMIN_PASSWORD` in `backend/.env`;
  five wrong tries from an address, then a 15-minute wait, `app/login_limit.py`):
  tabs Watch, Reflect, Practice, Behind the film, Details, Preview, Storyboard.
  Preview renders the real page in an iframe of the chosen screen (your own, 1920x1080, a phone) (the story page,
  Behind the film, and its home page cards). Watch also holds the Beyond
  the Screen link; Details is Identity, Publishing, Poster and Before
  release, each card saving on its own. "Save all changes"
  at the top of each editing tab (and About pages / Universal guide) runs
  every section's pending save: each `SaveBar` registers its save while it
  has changes (`registerSaver` in adminClient.ts), so a new form gets it by
  using `SaveBar` and returning its save's promise from `onSave`.

## Open items

- **Pre-launch gate** (until the public launch, midnight Pacific on Sunday
  10 Jan 2027): the whole site behind one password, `SITE_PASSWORD` in
  Vercel's environment (none set: no gate). The API refuses `/api` without
  the pass (an HttpOnly cookie) except `/api/site-access` and the admin's;
  an admin login also gives the pass. Reading published stories and photos
  is open (`OPEN_READS`, GET only) so Vercel's CDN can cache them; other
  gated responses can't be CDN-cached (they keep only their browser
  max-age). `app/site_gate.py` and
  `components/chrome/SiteGate.tsx`. It opens by itself at launch; then
  retire it: delete both, the middleware and endpoints in `main.py`,
  `SITE_PASSWORD` in config and on Vercel.

- PR #2 "Beyond the Screen" (Cooper, branch `beyond-the-screen`): TMDB film
  search. Preview is configured (token + switch scoped to that branch, preview
  DB migrated). Production: migrate, then merge; ships off. TMDB has approved
  every use, AI included, in writing. Raised: TMDB search can return
  adult titles despite `include_adult=false`.
- Vercel Hobby is non-commercial-use only; LGN probably needs Pro. Undecided.
- Placeholders on screen until real copy: People bios and one FAQ answer (admin-editable).
- Practice: the instruction (first line, black) and "For example:" options
  (the rest, grey, bulleted). AI-started versions may later be generated
  automatically; for now the admin picks the version by hand.
- Waiting on `beyond-the-screen` (Cooper): the searched-film popups and entry
  points (Improve this page / this section, the contribute form, Where to
  watch, "Not the right film?"). "Improve this question" is built for LGN
  stories (`question_feedback`); Cooper's `film_feedback` covers searched
  films, so the two inboxes may want merging once his branch lands.
- Privacy, Terms & Accessibility: the full documents (Karson / JoJo) and
  their "Read full ..." buttons are still to come; "[accessibility contact
  email]" is a placeholder in the admin text.
- Deferred: film submissions section, poster
  upload, Geme's return.
