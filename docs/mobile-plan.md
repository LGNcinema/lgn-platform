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
| Mobile-only | `src/mobile/` | `MobileHeader` (icon + "Menu", full-screen menu) |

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
| About x4 | About frames | done |
| Storyboard form | none | POC: the popup sheet, one field per row |
| Behind the Film | none | POC: one column, gallery two across |
| Invest | none | POC: title, Givebutter widget, rows, legal lines at the foot |
| For Filmmakers | none | POC: one column, fields one per row |
| A witness through time | none | POC: one column, no column heads |
| Watch mode (player) | none | unchanged; already fills the screen |

## 6. Open questions

- **Reflect intro and tier legend.** The mobile REFLECT frame has two
  paragraphs ("Once the film has had a moment to settle…", "Nothing you
  write is saved…") and the four-tier legend above Self. Desktop removed
  that copy (UX, 2026-11), so the phone follows desktop for now. Keep out, or
  add back to both?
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
