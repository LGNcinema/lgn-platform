# Mobile client

Source: Figma "LGN Web" mobile export (Section 1, twelve 402px frames).
Branch: `mobile`, cut from `ui-v3`. Status: every page has a phone layout;
the frames' pages follow the frames, the others are POCs (see section 5).

## 1. Which devices get it

Chosen by **window width**, not by device: 767px and narrower is the phone
layout; 768 and up (tablets included, for now) is desktop.

- `src/client.ts`: `useClient()` for components, and `<html data-client="mobile|desktop">`
  for CSS, both from one `matchMedia`, set before the first render
  (`main.tsx`). Rotating or resizing switches live.
- `?client=mobile` / `?client=desktop` forces one (review on a desktop
  browser); it survives in-site navigation like `?theme=`. Locally there's a
  "Layout" toggle with the dev buttons.
- `/admin` and the admin's preview iframe are always desktop.
- No user-agent sniffing: iPadOS reports itself as a Mac, and Vercel would
  have to vary its cache on it.
- To move tablets to the phone layout later, change `MOBILE_MAX_WIDTH`.

## 2. How the work is shared (one codebase, layout forked only where needed)

| Layer | How | Where |
| --- | --- | --- |
| Data, API, URL state, behaviour, popup copy | Shared, untouched | `App.tsx`, `api.ts`, every dialog component |
| Restyle / reorder | CSS only, `:root[data-client='mobile'] ...` blocks at the end of each component's own CSS file | Footer, popups, Reflect/Practice rows, About, Storyboard cards and reader, Invest, For Filmmakers, Behind the Film, A witness through time |
| Different structure | A `useClient()` branch inside the component, sharing its state | `StoryShell` (one column, labels split top/bottom), `CampfireHome` (W.R.P. as a popup; swipe), `Storyboard` (one card a page, Previous/Next), `AboutPage` (no menu/photos; step links) |
| Mobile-only | `src/mobile/` | `MobileHeader` (icon + "Menu", full-screen menu); `useSwipe` (touch swipe); `SlideRow` (one item at a time, sliding, swipe + "< Previous / Next >": Storyboard posts, Behind the film photos) |

Rules for the next pages:

1. Rearrange with CSS first; key every rule on `:root[data-client='mobile']`
   so desktop can't change. (Verified: desktop renders pixel-identical to
   `ui-v3` at 1920 and 1024 on all eleven pages.)
2. Fork structure inside the component when CSS can't do it, keeping one
   copy of the state and the popups.
3. Hide, don't delete: what the phone drops is skipped in render, desktop
   keeps it.

`App.tsx` was **not** split into Desktop/Mobile apps (an earlier idea): the
only app-level difference is the header, so the split would have churned the
file `ui-v3` changes most, for nothing.

Branch hygiene: merge `ui-v3` into `mobile` often; the mobile work is mostly
appended CSS blocks, so conflicts stay small. When `mobile` merges back,
phones get the new layout at once (it is width-based, not flagged).

## 3. Tokens

`index.css`, `:root[data-client='mobile']`: 28px margins; 16px body
(`--text-20`), 20px story text (`--text-36`), 32px titles and headings
(`--text-48`), 12px labels; boxed controls 36px tall, buttons 140px wide.
Desktop's `--dp` scaling isn't used on phones; each page sets its own px.

## 4. Popup template

Every `LgnDialog` (and the Storyboard drawers) is the frame's full-screen
sheet on phones: 12px caps label top left, `[x]` top right, the content 64px
under them. The content is each desktop popup's own component, so text is
written once. "Watch. Reflect. Practice." (a hover panel on desktop) opens as
this popup on phones: it's the template frame's example, with "Read more about
how it works".

- [x] How these guides are made, How "LGN Presents" works, Watch. Reflect. Practice.
- [x] Share, Need support?, + Cast and Crew, Add intention to calendar
- [x] Add to the Storyboard (form), Storyboard terms, the story reader
- [x] The menu (the sheet with the LGN icon as its label)
- [ ] Improve this section / question / page: belongs to `beyond-the-screen`
      (Cooper); it will pick up the sheet automatically.

## 5. Pages

| Page | Frame | State |
| --- | --- | --- |
| Header, Menu, Footer | all | done |
| Home (Go Beyond) | HOME | done; one card at a time, swipe or `<` `>` |
| Story: Watch | LGN PRESENTS—FEATURED | done |
| Story: Reflect | REFLECT | done (see open questions) |
| Story: Practice | none | Reflect's format (per Justin) |
| Storyboard list + reader | STORYBOARD, reader | done |
| About x4 | About frames + "ABOUT—LGN Cinema" (2026-12) | done; "< previous" / "next >" top left and right, the page's name in black on its own line under them, "< / >" again at the foot |
| Privacy, Terms & Accessibility | none | About's single column, no photo |
| Storyboard form | none | POC: the popup sheet, one field per row |
| Behind the Film | none | POC: one column, photos one at a time (swipe) |
| Invest | none | POC: title, intro, rows; the giving form after them (desktop: left column, 2027-01) |
| For Filmmakers | none | POC: one column, fields one per row |
| A witness through time | none | POC: one column, no column heads |
| Watch mode (player) | none | unchanged; already fills the screen |

## 6. Open questions

- The frames say "FAQs" and "Youtube"; the build keeps desktop's "FAQs +
  Credits" and "YouTube".
- Share on phones could use the system share sheet (`navigator.share`)
  instead of the three buttons.
- Real-device check still to do: iPhone Safari and Android Chrome on the
  Vercel preview (keyboard over the Reflect box and the Storyboard form,
  safe areas, the Vimeo player).

## 7. Reviewing

- In a desktop browser: add `?client=mobile` and narrow the window to ~400px
  (or use the device toolbar).
- Screenshots in this branch were taken at 402x874 against the Figma export.
  Note: in cloud sessions the licensed fonts can't be fetched, so renders
  there use the Helvetica/Arial fallback and run slightly wide.

## 8. UX round 1 (2026-12)

Done on `mobile`: search copy "Film title" / "Search" (desktop too); hero
raised under the wordmark; "Watch. Reflect. Practice." greys while pressed;
no focus boxes or tap flash on phones; more space between footer links and
50% more above the footer; the footer wordmark goes home (desktop too);
menu links spaced out; About from the header/menu always opens Life >
Numbers (desktop too); People rule-to-name on `--rule-gap`; Invest: widget
after the rows, intro on two lines, roomier lists; For filmmakers: no photo,
more room before the form; Storyboard reader: the story fills the first
screen; roomier form sections; film page: content higher, tabs locked under
the title, more room between the details and Reflect / Practice, "<" back to
LGN Presents.

## 9. UX round 2 (2026-12)

- Logos: only the home page's Life > Numbers wordmark, the header icon and
  the footer wordmark link home (on the home page, back to its top). The
  wordmark on About > Life > Numbers stays a heading: it becomes a GIF.
- Taps: links with a caret ("< Previous", "Next >", About's steps, the
  reader's "< Next / Previous >") never change when touched. Small text
  links without one go grey while pressed, never underlined.
- Reflect / Practice: one gap (--dim-gap, 48px) from the film's details to
  the intro, the intro to the versions, and the versions to Self.

## 10. Karson's round (2026-12-04)

On `mobile` (phones only): "Ready to watch" goes full screen and turns to
landscape where the browser allows (Android Chrome; iPhones only allow full
screen on a video, so there the player's own control stays the way in);
"< Back" on the story, Behind the film and watch pages; swiping between
stories in the Storyboard reader (the way the arrows point). Shared with
desktop, on `ui-v3` and merged in: see CLAUDE.md (Practice, Storyboard,
Invest text, calendar).

Not ready yet (waiting on UX / other work): clickable text styling (2, and
the footer links, 21); the LGN Presents teaser image (3); Behind the film /
Beyond the Screen order and CTAs (5); custom Behind the film buttons (6,
nice-to-have); TMDB search in the Storyboard form and For filmmakers (13,
Cooper's branch); Givebutter placement (16); the floating demo (i) (17).

## 11. UX round 3 (2026-12-08)

On `mobile` (phones only; desktop renders unchanged):

- Body copy 16/20 (`--leading: 1.25` on phones); more room above the
  footer on every page (`.page-body > main`, 72px).
- Home: the first screen is only the wordmark, "Watch. Reflect. Practice."
  (left as is: an easter egg on phones), the search and its note, centred;
  "LGN Presents" starts below the fold. Film cards 310 x 500 on the column's
  left edge, ">" beside them, "<" in the left margin; month and credit the
  same 12px. "How guides work." was already underlined on phones.
- About: more room between paragraphs, sections and people; FAQs unchanged.
- Invest: the intro closer under "Invest"; the two disclaimers closer. (The
  Givebutter widget went inside the Give row, then back after the rows.)
- Storyboard: no rule under the title; the top section spaced to UX's mock.
- Film page: "< LGN Presents" back link; more padding in the grey panel;
  the four corner labels at 11px; "Improve this question." on its own line
  under the button (desktop too, since 2026-12-09); Behind the film / Beyond the Screen spaced to UX's mock.
- Behind the film: "< Back" link; a blank line between each
  section's heading and text, more room before its button and between
  sections; the distributor / production logo smaller (120 x 44 max).

## 12. January revisions, round 1 (2026-12-23)

On `ui-v3`, phones and desktop together; see CLAUDE.md for what each is.
Phones only:

- Home: the search on one line; small grey "LGN Presents" over a down arrow
  at the foot of the first screen, level with the "i".
- Reflect / Practice: the film's details (date, logline, cast and crew) open
  in a popup from "+ Film info" under the tabs (and the note of care), so the section
  comes at once (`FilmInfoDialog`, the Cast and crew popup's look). On Watch they
  stay under the film. The tabs and the note are in the same place on all three (2027-01).
- Player: once playing (out of full screen) its box is the film's shape at
  the screen's width, not the screen's height, for the black bars iPhones
  showed. Still to check on an iPhone.
- Invest: the giving form under the Give row, the disclaimers under it.
- Player (2026-12-30): the pre-watch card is over the watch page. Android:
  "Ready to watch" starts the film, full screen and landscape. iPhone: it
  opens a dark screen, where Vimeo's play button opens the phone's own
  full-screen player. Closing either is back on the watch page. Still to check
  on real phones.
