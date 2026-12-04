# LGN Platform Backend

FastAPI Python backend for hosting monthly short film capsules.

## Setup & Running Locally

This backend is managed by `uv` and run inside Docker Compose.

### Local Development (inside Docker)
The simplest way to run both the frontend and backend is using Docker Compose. The backend service will automatically mount `./app` into the container and reload on changes.

Please see the [Root README](../README.md) for full Docker Compose instructions and commands.

### Local Python Virtual Environment (without Docker)
If you want to run or test locally outside Docker, make sure you have `uv` installed:
```bash
# Initialize venv and install dependencies
uv sync

# Run the API server
uv run uvicorn app.main:app --reload
```

## Configuration

Copy `.env.example` to `.env` and fill it in:

```bash
cp .env.example .env
```

`.env` is git-ignored; `.env.example` is the committed template and must never
contain a real secret.

## Admin API

`/api/admin/*` backs the internal portal LGN staff use to edit the full content
of any capsule — past, current, or upcoming.

### Auth model

Authentication is **one shared password**, stored in the backend `.env` as
`ADMIN_PASSWORD` and compared server-side in constant time. Deliberately *not*
a database vendor's auth product: the platform has already moved hosts once
(Supabase -> Neon), and the gate should not depend on a vendor we might drop.

Logging in exchanges the password for a stateless bearer token signed with
HMAC-SHA256 (`app/auth.py`, standard library only — no JWT dependency). The
token carries only its own expiry, so there is no session table and a redeploy
does not sign staff out.

> **A shared password gives no per-user audit trail.** Every edit is made by
> "the admin". The API can prove that whoever made a change knew the password;
> it cannot tell you *which* staff member made it, and it cannot revoke one
> person's access without revoking everyone's. If per-editor attribution ever
> matters — for accountability, or to answer "who changed this?" — that
> requires real user accounts, and this scheme should be replaced rather than
> extended.

Rotating the password is the only revocation mechanism. Because the token
signing key is derived from `ADMIN_PASSWORD` by default, **changing the
password immediately invalidates every token already issued**, signing everyone
out. Set `ADMIN_SECRET` explicitly only if you deliberately want rotation *not*
to end live sessions.

| variable | meaning |
| --- | --- |
| `ADMIN_PASSWORD` | The shared password. **Empty/unset ⇒ the portal is unconfigured and every admin endpoint returns 503.** |
| `ADMIN_SECRET` | Optional independent token-signing key. Empty ⇒ derived from `ADMIN_PASSWORD`. |
| `ADMIN_TOKEN_TTL_HOURS` | Token lifetime, default `12`. |

### Fail-closed default

An unset `ADMIN_PASSWORD` **never** means "no authentication required". Every
admin endpoint answers `503 Service Unavailable` with
`{"detail": "Admin portal is not configured"}`, so a deploy that forgets the
variable is locked, not wide open.

### Using it

```bash
# 1. Exchange the password for a token
TOKEN=$(curl -s -X POST http://localhost:8000/api/admin/login \
  -H 'Content-Type: application/json' \
  -d '{"password":"..."}' | python -c 'import json,sys; print(json.load(sys.stdin)["token"])')

# 2. Send it on every admin request
curl http://localhost:8000/api/admin/capsules -H "Authorization: Bearer $TOKEN"
```

Responses: `401` for a wrong password or a missing/expired/tampered token,
`503` when unconfigured, `404` with a descriptive detail for an unknown id.

### Endpoints

| method | path | notes |
| --- | --- | --- |
| `POST` | `/api/admin/login` | `{"password"}` → `{"token", "expires_at"}`. No token required. |
| `GET` | `/api/admin/session` | `{"valid": true}`. Used to restore a session after a page reload. |
| `GET` | `/api/admin/capsules` | **All** capsules including drafts and scheduled ones, `month` descending. |
| `GET` | `/api/admin/capsules/{id}` | Full `CapsuleDetail` (film + all collections). |
| `POST` | `/api/admin/capsules` | → 201 |
| `PATCH` | `/api/admin/capsules/{id}` | Partial update. Accepts `is_active` and `publish_at`; publishing one capsule does **not** unpublish the others. |
| `DELETE` | `/api/admin/capsules/{id}` | → 204. Cascades to film, reflections, practices, photos. |
| `PUT` | `/api/admin/capsules/{id}/film` | **Upsert** — a capsule has at most one film. |
| `POST` | `/api/admin/capsules/{id}/{collection}` | → 201 |
| `PATCH` | `/api/admin/{collection}/{item_id}` | Partial update. |
| `DELETE` | `/api/admin/{collection}/{item_id}` | → 204 |
| `GET` / `PUT` | `/api/admin/features/beyond-the-screen` | The visitor on/off switch for *Beyond the Screen* (below). `PUT {"enabled": true}` or `false` saves the choice; `null` goes back to the `BEYOND_THE_SCREEN_ENABLED` default. |
| `GET` / `POST` | `/api/admin/films` | The outside films LGN has touched; `POST {"tmdb_id"}` adds one. `GET /api/admin/films/search?q=` searches TMDB to find it. |
| `GET` / `PATCH` / `DELETE` | `/api/admin/films/{tmdb_id}` | One film's settings (handling, care note, logline), LGN's questions and its AI-started guide (`guide`, plus the guide as rows in `ai` to start from). `DELETE …/ai` starts the guide over (refused once LGN has edited it by hand). |
| `PUT` | `/api/admin/films/{tmdb_id}/prompts/{kind}` | **Replaces** LGN's whole `reflect` or `practice` set for a film in one transaction: `{"items": [{"dimension": "self", "content": …}]}`; a practice item's `steps` is its sentence on the first line, then its examples. One item per circle at most; an empty list removes LGN's set. This is what the admin screen saves with. |
| `POST` / `PATCH` / `DELETE` | `/api/admin/film-prompts[/{id}]` | LGN's questions one row at a time, for API clients. A film is required: Universal is the site-wide guide (`/api/guide`, Site pages > Universal guide). |
| `GET` / `PATCH` / `DELETE` | `/api/admin/film-feedback[/{id}]` | The visitor inbox. `?types=not_found,suggestion` leaves out reports, which live in the review queue. |
| `GET` | `/api/admin/film-review` | The review queue: held films, guides waiting for review and films with an open report, reports first. `?status_filter=reported\|all\|<status>` and `?tag=` browse the rest. |
| `GET` / `POST` | `/api/admin/film-review/{tmdb_id}[/{action}]` | One film's pipeline state in full (brief, guide, review, tags, reports). Actions: `approve`, `confirm`, `clear`, `release`, `keep-held`, `restore`, `run`; clear, release, restore and run run the pipeline in the request. |
| `PATCH` | `/api/admin/film-review/{tmdb_id}/guide` | LGN edits by hand: the guide's text (generation then never overwrites it), the Watch and stand-taking notes, the Storyboard switch. |
| `GET` / `PUT` / `POST` | `/api/admin/film-ai/prompts[/{name}[/activate/{version}]]` | The three prompts, versioned: save new wording or make an old version active again. |
| `GET` | `/api/admin/film-ai/runs`, `/api/admin/film-ai/cost` | The generation log (`?tmdb_id=`, `?full=true`) and the cost summary (today, 7 days, all time, the daily cap). |

`{collection}` is one of `reflections`, `practices`.

**PATCH semantics.** Bodies are applied with `model_dump(exclude_unset=True)`:
a field you omit is left unchanged, and a field you send explicitly as `null`
clears that (nullable) column. Sending `{"title": "New"}` will not blank out
everything else.

**PUT film.** Because films are 1:1 with capsules, the editor should not have
to know whether it is creating or replacing. This route creates the film when
the capsule has none and updates it otherwise, and runs the same embed parsing
and Vimeo enrichment described under *Film video sources* below — so an admin
can paste a raw `<iframe>` snippet and get `video_provider` / `video_id` /
`video_hash` / `thumbnail_url` / `video_duration_seconds` filled in.

### Which endpoints are protected

Admin-only (bearer token required): everything under `/api/admin/*`, plus the
pre-existing content writes, which used to be open to the internet —
`POST /api/capsules`, `POST /api/capsules/{id}/film`,
`POST /api/capsules/{id}/reflections`,
`POST /api/capsules/{id}/practices`.

Intentionally public: **all** `GET` endpoints, and the visitor submission
routes `/api/submissions/contact`, `/api/submissions/film`,
`/api/submissions/reflection`, `/api/submissions/storyboard`,
`/api/submissions/film-feedback` — the public website posts to these
anonymously and must keep working.

The *Beyond the Screen* routes (`/api/films/*` and `film-feedback`) are public
but answer `404` while the feature switch is off. `GET /api/features` (what the
site should show) is always public and never cached.

Public and open are not the same thing, though: the public capsule `GET`s serve
**only published capsules**. See *Capsule publication* below.

## Capsule publication

**Many capsules are published at once.** They are the tab bar on the public
site. The **current** capsule is simply the published capsule with the greatest
`month` — `month` is `YYYY-MM`, so lexical ordering is chronological. There is
no "exactly one live capsule" rule any more, and publishing a capsule never
demotes its siblings.

Two writable columns drive it, and one derived field reports the result:

| field | kind | meaning |
| --- | --- | --- |
| `is_active` | writable `bool` | **Means "published".** The column keeps its historical name to avoid a rename migration. It is *not* exclusive — many rows may have it set. |
| `publish_at` | writable, nullable `datetime` | Scheduled go-live, **naive UTC** (matching `created_at`). NULL = not scheduled. Send an explicit `null` to clear a schedule. |
| `is_published` | read-only `bool` | Derived server-side. Present on every capsule response; rejected as input. |

### The rule

```
published  ==  is_active = TRUE
               OR (publish_at IS NOT NULL AND publish_at <= utcnow())
```

It is **derived at read time — there is no cron job and no background worker**,
and nothing ever flips `is_active` on a schedule. The moment `publish_at` slips
into the past, the next request already sees the capsule; `is_active` stays
`false` in the database forever.

The rule is written **once**, as the `Capsule.is_published` hybrid property in
`app/models.py`, whose Python form (one loaded row) and SQL form (the row
filter) are defined together so they cannot drift. `app/main.py` exposes it as
`_published_filter()` (a SQLAlchemy condition) and `_is_published(capsule)`; no
endpoint spells the comparison out again.

`is_published` is returned to clients so the admin portal can label the three
states without doing its own clock arithmetic — a browser with skewed time
would otherwise disagree with what the API actually serves:

| state | `is_active` | `publish_at` | `is_published` |
| --- | --- | --- | --- |
| draft | `false` | `null` | `false` |
| scheduled | `false` | future | `false` |
| published | `true` *or* `false` | anything *or* past | `true` |

### What the public sees

| endpoint | behaviour |
| --- | --- |
| `GET /api/capsules` | **Published only**, `month` descending. Feeds the public tab bar. |
| `GET /api/capsules/{id}` | **404 if not published** — with the *same* detail string as a genuinely missing id. |
| `GET /api/capsules/active` | The published capsule with the greatest `month`. `404` when nothing is published. |

The matching 404 detail is deliberate: an unpublished capsule must be
indistinguishable from a typo. A `CapsuleDetail` carries the film's `video_id`
and `video_hash`, so merely confirming that id 7 exists but is embargoed would
be enough to make an unreleased film findable by anyone guessing ids.

`GET /api/capsules/active` no longer falls back to the most recently created
capsule when nothing is published — that fallback served drafts to the public.
It answers `404 No active monthly capsule found.` instead.

### What the admin sees

`GET /api/admin/capsules` and `GET /api/admin/capsules/{id}` are **never**
filtered by publication state. Previewing a draft or a scheduled capsule before
it goes live is the whole point of the editor.

## Film video sources

A film's video is stored as a **provider-tagged source** rather than a bare URL, so
the platform can move from Vimeo embeds to Mux or self-hosted files without a
frontend rewrite. Columns on `films` (all nullable):

| field | meaning |
| --- | --- |
| `video_provider` | `vimeo` / `mux` / `youtube` / `file`. NULL means "infer from `video_url`". |
| `video_id` | Provider asset id. Vimeo: the numeric id (`1052574030`). Mux: the playback id. |
| `video_hash` | Vimeo private/unlisted hash — the `h=` query param (`53c90178cb`). NULL for other providers. |
| `video_aspect_ratio` | e.g. `16 / 9`. The frontend defaults to `16 / 9` when NULL. |
| `video_duration_seconds` | Runtime badge shown before the player loads. |
| `captions_url` | Future WebVTT track. |

`video_url` is kept for backward compatibility and for the `file` provider, but it
is **nullable**: a Vimeo-hosted film is fully described by
`video_provider` + `video_id` + `video_hash`.

### Pasting a raw embed

`app/video.py` exposes `parse_video_source(raw)`, which normalizes whatever a
studio sends into a `(provider, video_id, video_hash)` triple. It accepts a full
`<iframe>` embed snippet (HTML entities such as `&amp;` are unescaped first), a
`https://player.vimeo.com/video/ID?h=HASH` URL, a `https://vimeo.com/ID/HASH`
URL, YouTube and Mux URLs, and plain file URLs.

`POST /api/capsules/{capsule_id}/film` runs this automatically: if the request
supplies `video_url` but no `video_provider`, the provider fields are populated
from it. Explicitly-supplied values are never overwritten, so an admin can paste
the raw snippet into `video_url` and let the API sort it out.

> **Caution for API clients — changing a film's video.** Explicit provider fields
> always win over `video_url`. So if you send a *new* `video_url` while echoing
> back the `video_provider` / `video_id` / `video_hash` from a previous response,
> the new URL is stored but the old provider fields are kept — and since the
> player prefers the explicit columns, **the site keeps playing the old film**.
> When you change the video, send `video_url` with `video_provider`, `video_id`,
> `video_hash`, `thumbnail_url` and `video_duration_seconds` all omitted or null,
> so the server re-derives them. The admin portal's Film panel does this for you;
> anything else calling this API directly must do it deliberately.

## Environment

Settings live in `app/config.py` and are read from `backend/.env` (gitignored) or
the environment. `DATABASE_URL` defaults to local SQLite; `ANTHROPIC_API_KEY`
enables the Geme chat (`/api/geme/*`) and leaves it disabled when unset. See the
[Geme section of the root README](../README.md#geme-practice--keep-exploring--take-it-inward).
*Beyond the Screen* adds `TMDB_READ_ACCESS_TOKEN` (or `TMDB_API_KEY`),
`BEYOND_THE_SCREEN_ENABLED`, `FILM_AI_ENABLED`, `FILM_AI_ALLOW_WITH_TMDB`,
`FILM_AI_DAILY_CAP`, the model settings (`FILM_AI_{RESEARCH,WRITING,REVIEW}_MODEL`,
`FILM_AI_MAX_SEARCHES`; the key is Geme's `ANTHROPIC_API_KEY`) and the alert settings
(`FILM_ALERT_EMAILS`, `RESEND_API_KEY`); each is explained in `.env.example` and
under *Beyond the Screen* below.

Try a turn without the UI:
```bash
curl -s -X POST http://localhost:8000/api/geme/chat \
  -H "Content-Type: application/json" \
  -d '{"capsule_id": 1, "messages": []}'
```


## Beyond the Screen (proof of concept)

Search any film and Reflect / Practice on it, without the film embedded.

- **On/off switch.** Admin portal -> Go Beyond films -> *Visitor access*. Off hides the film search,
  every film page and the About page's Credits tab (where TMDB is credited), and the public film
  endpoints answer 404; the admin keeps working. The saved choice lives in the `site_settings` table, so each database (staging, production)
  has its own. If nothing is saved it follows `BEYOND_THE_SCREEN_ENABLED` (default **off**).
- **Database.** Locally the dev bootstrap's `create_all` makes the tables. Anything migration-driven
  (`DB_BOOTSTRAP=false`, i.e. Neon) needs `migrations/20261105120000_beyond_the_screen.sql` and then
  `migrations/20261201120000_ai_guide_pipeline.sql` (`migrate.py up --neon <branch>`); both are
  additive and idempotent. Universal is **not** stored here: it is main's site-wide guide
  (`/api/guide`), the same as on every story.
- **Watch tab (non-LGN films).** The picture is a still from TMDB (its "backdrops": the best-voted
  one with no text on it, else the poster, else a title card). Play opens **Where to watch**
  (`GET /api/films/{id}/watch?region=US`): TMDB's watch-provider data, which TMDB sources from
  **JustWatch and requires be credited** (the panel's footer and the About -> Credits tab; TMDB
  revokes the key otherwise). TMDB names the services but gives no link to the film on them, so each
  button is that service's own **search for the title**, built on the server from the TMDB provider id
  (`app/watch_links.py`; ~90% of real buttons). A service it doesn't know opens TMDB's page instead.
  To add one: add its search address and a test there. Stills are TMDB publicity art: TMDB does not own them, so ask TMDB about
  them in the approval email. "How this film was made" is hidden for these films until it has content.
- **TMDB.** With no credentials and `ENV=development`, search answers from a built-in sample of films
  (`app/tmdb.py`). Put `TMDB_READ_ACCESS_TOKEN` (or `TMDB_API_KEY`) in the git-ignored `.env` for real
  data, and check it with `python -m app.tmdb "the godfather"` (prints results, never the key).
- **AI-started guides** (the pipeline from "LGN Library: AI-Started Guide Pipeline"). The first time
  someone opens a film, the page asks the server to start its guide; the job is **research** (with web
  search, an internal brief nobody sees) -> **writing** (a reflection and a practice with three
  examples per circle, or a decline) -> **review** (a checklist), with one automatic rewrite if review
  fails. Outcomes: `published`; `awaiting_review` (guide saved, Universal shows, LGN is emailed);
  `held` (harmful by design or production harm: a hold note and a text box, LGN is emailed);
  `universal_only`; `excluded` (rated NC-17/X, TMDB-adult, or flagged beyond R: no page, not in
  search, LGN can restore it). The code is `app/film_pipeline.py` (the states and what LGN's actions
  do), `app/film_llm.py` (the model calls), `app/film_prompt_store.py` (the three prompts, versioned and
  editable in the admin, seeded from the doc), `app/film_eligibility.py` (the rating rules).
  - **A job runs in steps and resumes.** Each step is saved before the next, a lease keeps it to one
    job per film, and the page asks again while it waits, so a request that hits the time limit just
    carries on at the next step. Set the backend's `maxDuration` high enough for one step (see
    `vercel.json`). `FILM_AI_DAILY_CAP` bounds the jobs visitors start each day.
  - **What reaches a model:** the film's title and year, plus director and a short overview when TMDB
    has them (the scope TMDB approved in writing). Never cast, genres, images or a visitor's writing
    (`tests/test_film_anthropic.py` checks the request itself). `FILM_AI_ENABLED` is the kill switch (unset:
    on in development, off elsewhere); a real model also needs `ANTHROPIC_API_KEY` (Geme's), and while a TMDB
    credential is set it needs `FILM_AI_ALLOW_WITH_TMDB=true`. Without a key, development answers with
    clearly marked `[Sample]` guides (every scenario in the doc's acceptance list), so the whole flow
    can be tried for free.
  - **Models.** Claude, through Anthropic's SDK and the `ANTHROPIC_API_KEY` Geme already uses (no other
    service), with Anthropic's own web search for the research step: $0.01 a search, and
    `FILM_AI_MAX_SEARCHES` caps a research turn. Name a model per step (`claude-haiku-5-5`):
    `FILM_AI_RESEARCH_MODEL`, `FILM_AI_WRITING_MODEL`, `FILM_AI_REVIEW_MODEL` (review can be cheaper).
    Anthropic reports tokens and searches, not dollars, so the logged cost is worked out from list prices
    (`ANTHROPIC_PRICES` in `film_llm.py`; a model that isn't in it has no cost, never a guess). Newer Claude
    models reason before they answer, and that counts toward `max_tokens` (a first trial on Haiku 5.5 was
    cut off mid-JSON), so each call is allowed `THINKING_HEADROOM` more than the step's own limit.
    Writing and review answer under a JSON Schema (`GUIDE_SCHEMA`, `REVIEW_SCHEMA` in `film_pipeline.py`:
    structured outputs), so they can't come back as malformed JSON: without it Haiku 5.5's review did about
    half the time. Research searches the web, and a search's citations can't be combined with a schema, so it
    is read as before.
  - **Try models from the command line** (a dry run by default: nothing is saved, nothing emailed):
    `python -m app.film_ai_cli doctor` (what a real run still needs), `... models` (cheapest first, with
    prices), `... run "Aftersun" --year 2022 --research-model ... --writing-model ... --review-model ...`,
    `... acceptance` (the doc's pre-launch list, with each film's expected status), `... prompts`.
    Add `--stub` for the sample model, `--json FILE` to keep everything a run produced, `--save` to use
    the real database. The tool signs in with `ANTHROPIC_API_KEY` or, with none, with the `ant auth login`
    profile on your machine (the Anthropic SDK finds it by itself). The server needs the key. The one
    exception is development on your own machine: `FILM_AI_USE_LOGIN=true` lets a server running there use
    your login too, so a film page can be tried end to end with no key. Docker can't see the login, and it
    does nothing on Vercel.
  - **A first real run on a cheap model:** (1) `ant auth login` (or `ANTHROPIC_API_KEY` in `backend/.env`);
    (2) `doctor` should say Ready; (3) `models` lists what is on offer, cheapest first; (4) `run "Paddington 2"
    --year 2017 --model claude-haiku-5-5 --json /tmp/run.json`. Set `FILM_AI_MODEL=<model>` in `backend/.env`
    *before* the site can start a job (a step with no model chosen runs on `GEME_MODEL`, the chat model,
    which is probably the priciest) and restart the API. The research step costs most (searches are billed
    on top of tokens); a small model may break the JSON or the rules, which the run says plainly, and that
    is the information a trial is for.
  - **Every run is logged** (`film_ai_runs`): the model, input, output, tokens, searches and cost of each
    step, any draft that failed review with the reasons, and errors (Admin > Prompts and cost).
  - **Alerts.** A held film, a guide awaiting review and a "Report this page" are logged and, with
    `FILM_ALERT_EMAILS` and `RESEND_API_KEY` set, emailed (Resend's HTTP API).
- **Launch is blocked** until TMDB approves in writing (their terms forbid use with AI). Don't turn
  the switch on for the public site before then.
- Tests: `uv run pytest` (from `backend/`).
