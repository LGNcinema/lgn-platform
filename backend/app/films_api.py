"""Beyond the Screen: search any film, then Reflect and Practice on it.

Public:  /api/films/*  and  POST /api/submissions/film-feedback
Admin:   /api/admin/films*, /api/admin/film-prompts*, /api/admin/film-feedback*

Nothing from TMDB is stored: details are fetched live on every call and only
LGN's own settings and writing (external_films, film_prompts, film_feedback)
live in the database. See app/tmdb.py.

Viewers only ever see four flags: excluded, held, heavy and ai_off.

A film's own guide is a story's: Reflect and Practice rows (film_prompts) with a version per
kind (AI-started, LGN or Filmmaker), edited with the stories' admin panels. A published
AI-started guide is copied into the rows, and LGN edits it there and moves the version up.

Which questions a film shows (resolved separately for Reflect and Practice):
  excluded        -> not in search, and its page is the excluded message: rated NC-17/X,
                     TMDB-adult, flagged beyond_r by the research, or excluded by LGN;
                     LGN can restore it
  ai_off          -> LGN turned the AI-started guide off: Universal, plus the film's own
                     guide where LGN has moved it past AI-started, and nothing is generated
  universal_only  -> Universal, with the not-enough-information line (unless LGN wrote some)
  otherwise       -> per kind, Universal (the site-wide guide, /api/guide, the same as every
                     story) is always offered, with the film's own guide beside it once it
                     has rows, as its version.

A film in the pipeline's hold states (held, confirmed_harmful) shows only its
note and a text box: no questions at all. A heavy film (research rated its weight
"significant" or "heavy") also carries the standard heavy-film note.
"""

from __future__ import annotations

import re
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from typing import Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.concurrency import run_in_threadpool
from sqlalchemy import func
from sqlalchemy.orm import Session

from app import features, film_ai, film_eligibility, film_llm, film_models, film_pipeline, film_prompt_store, models, notify, ratelimit, schemas, tmdb
from app.auth import require_admin
from app.config import settings
from app.database import get_db


def require_beyond_enabled(db: Session = Depends(get_db)) -> None:
    """Off means the feature does not exist for visitors: a plain 404, the same
    as any unknown address. Admin routes are not gated, so LGN can keep editing
    while it is off."""
    if not features.enabled(db, features.BEYOND):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not found.")


# Visitor-facing routes (gated by the switch) and admin routes (always on).
public = APIRouter(dependencies=[Depends(require_beyond_enabled)])
router = APIRouter()

# What a film's page asks for when the film isn't in the Library: the page shows the excluded message.
EXCLUDED = "excluded"

# CDN hints (Vercel honours s-maxage). Short, because LGN's own settings
# (held, care note) ride along on the details response.
SEARCH_CACHE = "public, s-maxage=3600, stale-while-revalidate=86400"
DETAILS_CACHE = "public, s-maxage=300, stale-while-revalidate=3600"
# Where to watch changes slowly, and the answer is per region (the CDN keys on the query).
WATCH_CACHE = "public, s-maxage=3600, stale-while-revalidate=86400"
NO_CACHE = "no-store"

KIND_ORDER = ("reflect", "practice")
DIM_ORDER = {"self": 0, "neighbor": 1, "world": 2}
TIER_RANK = {"ai": 1, "lgn": 2, "filmmaker": 3}


# ------------------------------------------------------------------ helpers


def _norm(text: Optional[str]) -> str:
    return re.sub(r"[^a-z0-9]+", " ", (text or "").lower()).strip()


def _clean(value: Optional[str]) -> Optional[str]:
    value = (value or "").strip()
    return value or None


def _lgn_films(db: Session) -> list:
    """(capsule, film) for every published LGN story."""
    return (
        db.query(models.Capsule, models.Film)
        .join(models.Film, models.Film.capsule_id == models.Capsule.id)
        .filter(models.Capsule.is_published)
        .all()
    )


def _linked_stories(db: Session) -> dict:
    """{tmdb_id: capsule_id} for the published stories linked to a TMDB film: that film is the story."""
    return dict(
        db.query(models.Capsule.tmdb_id, models.Capsule.id)
        .filter(models.Capsule.tmdb_id.isnot(None), models.Capsule.is_published).all()
    )


def _lgn_capsule_for(db: Session, tmdb_id: int) -> Optional[int]:
    return _linked_stories(db).get(tmdb_id)


TITLE_FRESH = timedelta(days=30)     # a visit rewrites a title older than this
TITLE_MAX_AGE = timedelta(days=150)  # the admin's list refreshes one older than this (TMDB allows six months)


def _remember_title(ext: models.ExternalFilm, film: dict) -> None:
    """Keep TMDB's title and year on the film for the admin's lists, refreshed (TMDB's terms: never cached
    longer than six months). Written only when it changed or is getting old, so a visit rarely writes."""
    now = datetime.utcnow()
    title, year = film.get("title"), film.get("year")
    if (ext.title, ext.year) != (title, year) or not ext.title_checked_at or now - ext.title_checked_at > TITLE_FRESH:
        ext.title, ext.year, ext.title_checked_at = title, year, now


def _from_tmdb(call, *args) -> dict:
    """Run a TMDB lookup, with TMDB's failure modes turned into HTTP ones."""
    if not tmdb.is_available():
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Film search is not set up on this server.")
    try:
        return call(*args)
    except tmdb.TmdbError as exc:
        if exc.kind == "not_found":
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Film not found.")
        if exc.kind == "rate_limited":
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Film lookup is busy. Try again in a moment.",
                                headers={"Retry-After": "10"})
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Film lookup is unavailable right now.")


def _tmdb_details(tmdb_id: int) -> dict:
    return _from_tmdb(tmdb.details, tmdb_id)


def _get_ext(db: Session, tmdb_id: int) -> Optional[models.ExternalFilm]:
    return db.query(models.ExternalFilm).filter(models.ExternalFilm.tmdb_id == tmdb_id).first()


def _get_or_create_ext(db: Session, tmdb_id: int) -> models.ExternalFilm:
    ext = _get_ext(db, tmdb_id)
    if ext is None:
        ext = models.ExternalFilm(tmdb_id=tmdb_id)
        db.add(ext)
        try:
            db.commit()
        except Exception:  # two first visits raced on the unique tmdb_id
            db.rollback()
            ext = _get_ext(db, tmdb_id)
            if ext is None:
                raise
            return ext
        db.refresh(ext)
    return ext


def _sorted(rows: List[models.FilmPrompt]) -> List[models.FilmPrompt]:
    return sorted(rows, key=lambda r: (DIM_ORDER.get(r.dimension, 9), r.position, r.id))


def _out(rows: List[models.FilmPrompt], kind: str) -> List[schemas.FilmPromptOut]:
    return [schemas.FilmPromptOut.model_validate(r) for r in _sorted(rows) if r.kind == kind]


def _rows(db: Session, ext_id: int) -> List[models.FilmPrompt]:
    """The film's own guide: its Reflect and Practice rows."""
    return db.query(models.FilmPrompt).filter(models.FilmPrompt.external_film_id == ext_id).all()


def _guide_of(db: Session, ext: Optional[models.ExternalFilm]) -> Optional[models.FilmGuide]:
    return db.query(models.FilmGuide).filter_by(external_film_id=ext.id).first() if ext is not None else None


def _ai_reply(g: Optional[models.FilmGuide]) -> dict:
    return {"status": g.status if g else "none"}


# The page shows three steps; the rewrite is writing again and the second review is review again.
_PAGE_STAGE = {"research": "research", "writing": "writing", "rewrite": "writing", "review": "review", "review2": "review"}
DEFAULT_ESTIMATE = 120          # seconds, until there are finished guides to learn from
ESTIMATE_RANGE = (45, 420)      # a guess is never shorter or longer than this


def _typical_seconds(db: Session) -> int:
    """How long a guide usually takes, from the last ones built: the median, so one slow retry
    doesn't move it. A few guides are needed before the default gives way to it."""
    rows = (
        db.query(models.FilmAiRun.started_at, models.FilmAiRun.finished_at)
        .filter(models.FilmAiRun.finished_at.isnot(None), models.FilmAiRun.outcome == "published")
        .order_by(models.FilmAiRun.finished_at.desc())
        .limit(20)
        .all()
    )
    seconds = sorted((done - began).total_seconds() for began, done in rows if began and done)
    if len(seconds) < 3:
        return DEFAULT_ESTIMATE
    return int(min(max(seconds[len(seconds) // 2], ESTIMATE_RANGE[0]), ESTIMATE_RANGE[1]))


def _building(db: Session, g: models.FilmGuide) -> Optional[schemas.FilmGuideBuilding]:
    """Where a guide being written has got to; None when none is (a guide waiting to be retried
    still counts: the page keeps asking)."""
    if g.status not in ("generating", "failed"):
        return None
    run = db.get(models.FilmAiRun, g.run_id) if g.run_id else None
    elapsed = (datetime.utcnow() - run.started_at).total_seconds() if run is not None and run.started_at else 0
    return schemas.FilmGuideBuilding(
        stage=_PAGE_STAGE.get(g.stage), elapsed_seconds=max(0, int(elapsed)), estimate_seconds=_typical_seconds(db),
    )


def _decisions(db: Session, ids: List[int]) -> dict:
    """Search: which of these films LGN or the research has decided about.
    "hidden" never appears; "restored" is shown whatever its rating."""
    out: dict = {}
    if not ids:
        return out
    rows = (
        db.query(models.ExternalFilm.tmdb_id, models.FilmGuide.status, models.FilmGuide.rating_override)
        .outerjoin(models.FilmGuide, models.FilmGuide.external_film_id == models.ExternalFilm.id)
        .filter(models.ExternalFilm.tmdb_id.in_(ids))
        .all()
    )
    for tmdb_id, status_, override in rows:
        if override:
            out[tmdb_id] = "restored"
        elif status_ == "excluded":
            out[tmdb_id] = "hidden"
    return out


def _excluded(db: Session, film: dict, ext: Optional[models.ExternalFilm]) -> bool:
    """No page for this film: TMDB-adult or rated NC-17/X, or flagged beyond_r by the research
    (unless LGN restored it)."""
    g = _guide_of(db, ext)
    override = g.rating_override if g else None
    if g is not None and g.status == "excluded" and not override:
        return True
    return film_eligibility.is_excluded(film, override)


def _guide_info(db: Session, g: Optional[models.FilmGuide], *, guide_off: bool = False) -> schemas.FilmGuideInfo:
    """What the page may know about a guide. Nothing internal: never why a film was held, and
    never the tags."""
    if g is None:
        return schemas.FilmGuideInfo()
    hold = {"held": "hold", "confirmed_harmful": "stand"}.get(g.status)
    note = {
        "hold": film_pipeline.HOLD_NOTE,
        "stand": g.stand_taking_note or film_pipeline.stand_taking_default("This film"),
    }.get(hold)
    return schemas.FilmGuideInfo(
        status=g.status,
        building=None if hold else _building(db, g),
        hold=hold,
        hold_note=note,
        heavy=bool(not hold and film_pipeline.is_heavy(g.brief)),
        # Not enough to write from, or the guide failed review: the Universal guide and a line saying so.
        # (A film whose guide is off has no message.)
        not_enough_info=bool(g.status == "universal_only" and not guide_off),
        experimental=bool(not hold and (g.brief or {}).get("format") == "non_narrative"),
        watch_note=_clean(g.watch_note) if not hold else None,
    )


def _detail_out(film: dict, ext: Optional[models.ExternalFilm], lgn_capsule_id: Optional[int]) -> schemas.FilmDetail:
    """The public view of a film."""
    return schemas.FilmDetail(
        tmdb_id=film["tmdb_id"],
        title=film["title"],
        year=film.get("year"),
        runtime=film.get("runtime"),
        director=film.get("director"),
        cast=film.get("cast", []),
        genres=film.get("genres", []),
        poster_url=film.get("poster_url"),
        still_url=film.get("still_url"),
        care_note_shown=ext.care_note_shown if ext else None,
        care_note=ext.care_note if ext else None,
        logline=ext.logline if ext else None,
        interview_url=ext.interview_url if ext else None,
        bts_filmmaker=ext.bts_filmmaker if ext else None,
        bts_intention=ext.bts_intention if ext else None,
        bts_process=ext.bts_process if ext else None,
        lgn_capsule_id=lgn_capsule_id,
    )


# ------------------------------------------------------------------ public


@public.get("/api/films/search", response_model=schemas.FilmSearchResponse)
def search_films(request: Request, response: Response, q: str = "", db: Session = Depends(get_db)):
    """LGN's own films first, then TMDB's movies, without the excluded ones (TMDB-adult, rated
    NC-17 or X, hidden by LGN or flagged by the research) unless LGN restored them."""
    ratelimit.check(request, "film-search", limit=40, window_seconds=60)
    q = q.strip()[:100]
    if len(q) < 2:
        return schemas.FilmSearchResponse(results=[])

    needle = _norm(q)
    results: List[schemas.FilmSearchResult] = []
    listed = set()  # the stories already in the results
    stories = {capsule.id: (capsule, film) for capsule, film in _lgn_films(db)}

    def story_result(capsule, film):
        listed.add(capsule.id)
        return schemas.FilmSearchResult(
            title=film.title or capsule.title, poster_url=film.thumbnail_url, source="lgn", capsule_id=capsule.id,
        )

    for capsule, film in stories.values():
        if needle and (needle in _norm(film.title) or needle in _norm(capsule.title)):
            results.append(story_result(capsule, film))
    linked = _linked_stories(db)

    notice = None
    unchecked = False
    if not tmdb.is_available():
        notice = "Searching other films isn't available right now."
    else:
        try:
            hits = tmdb.search(q)
            hits, complete = film_eligibility.filter_results(hits, _decisions(db, [h["tmdb_id"] for h in hits]), tmdb.us_rating)
            unchecked = not complete  # a rating couldn't be fetched: the film's page checks again
            for hit in hits:
                story = linked.get(hit["tmdb_id"])
                if story is None:
                    results.append(schemas.FilmSearchResult(source="tmdb", **hit))
                elif story not in listed and story in stories:  # the TMDB film is that story: list the story
                    results.append(story_result(*stories[story]))
        except tmdb.TmdbError as exc:
            notice = "Film search is busy. Please try again in a moment." if exc.kind == "rate_limited" \
                else "Film search is unavailable right now. Please try again soon."

    # A degraded or unchecked answer must not be held by the CDN.
    response.headers["Cache-Control"] = NO_CACHE if (notice or unchecked) else SEARCH_CACHE
    return schemas.FilmSearchResponse(results=results, notice=notice)


@public.get("/api/films/{tmdb_id}", response_model=schemas.FilmDetail)
def film_detail(tmdb_id: int, request: Request, response: Response, db: Session = Depends(get_db)):
    ratelimit.check(request, "film-detail", limit=60, window_seconds=60)
    film = _tmdb_details(tmdb_id)
    if _excluded(db, film, _get_ext(db, tmdb_id)):  # the page says so: "This film isn't in our Library"
        raise HTTPException(status.HTTP_404_NOT_FOUND, EXCLUDED)
    lgn_id = _lgn_capsule_for(db, tmdb_id)
    if lgn_id is not None:  # the film is one of LGN's stories: the page goes there, and nothing is stored
        response.headers["Cache-Control"] = DETAILS_CACHE
        return _detail_out(film, None, lgn_id)
    # Only a film TMDB confirmed (and that is included) gets a row, so random ids can't fill the table.
    ext = _get_or_create_ext(db, tmdb_id)
    _remember_title(ext, film)
    db.commit()
    response.headers["Cache-Control"] = DETAILS_CACHE
    return _detail_out(film, ext, None)


@public.get("/api/films/{tmdb_id}/watch", response_model=schemas.FilmWatch)
def film_watch(tmdb_id: int, request: Request, response: Response, region: str = "US",
               db: Session = Depends(get_db)):
    """Where the film can be watched, in the visitor's region (two letters; the
    site's default is the US). TMDB's data, which TMDB sources from JustWatch: the
    page that shows it must credit JustWatch."""
    ratelimit.check(request, "film-watch", limit=60, window_seconds=60)
    region = region.strip().upper()
    if not re.fullmatch(r"[A-Z]{2}", region):
        region = "US"
    g = _guide_of(db, _get_ext(db, tmdb_id))
    if g is not None and g.status == "excluded" and not g.rating_override:  # its page is the excluded message
        raise HTTPException(status.HTTP_404_NOT_FOUND, EXCLUDED)
    data = _from_tmdb(tmdb.watch, tmdb_id, region)
    response.headers["Cache-Control"] = WATCH_CACHE
    return data


@public.get("/api/films/{tmdb_id}/prompts", response_model=schemas.FilmPromptsResponse)
def film_prompts(tmdb_id: int, response: Response, db: Session = Depends(get_db)):
    # Never cached: an admin edit must show on the next visit.
    response.headers["Cache-Control"] = NO_CACHE
    ext = _get_ext(db, tmdb_id)
    guide_off = bool(ext and ext.guide_off)
    ai_off = not film_ai.ai_enabled(db)
    g = _guide_of(db, ext)
    if g is not None and g.status == "excluded" and not g.rating_override:
        raise HTTPException(status.HTTP_404_NOT_FOUND, EXCLUDED)

    info = _guide_info(db, g, guide_off=guide_off)
    if ai_off:  # AI-started guides are off: nothing is being written, and nothing says why it wasn't
        info.building, info.not_enough_info = None, False
    # Held: its note and a text box, no questions at all. Guide off: the Universal guide only.
    if ext is None or info.hold or guide_off:
        return schemas.FilmPromptsResponse(guide_off=guide_off, ai_off=ai_off, guide=info)

    # The film's own guide, read as a story's: each kind's rows and its version, with Universal (the
    # site-wide guide, /api/guide, which the page reads itself) always beside it. With AI-started guides
    # off, a kind still at AI-started is Universal only.
    shown = [k for k in KIND_ORDER if not (ai_off and getattr(ext, f"{k}_tier") == "ai")]
    rows = [r for r in _rows(db, ext.id) if r.kind in shown]
    if rows:
        info.not_enough_info = False
    return schemas.FilmPromptsResponse(
        ai_off=ai_off, reflections=_out(rows, "reflect"), practices=_out(rows, "practice"),
        reflect_tier=ext.reflect_tier, practice_tier=ext.practice_tier, guide=info,
    )


@public.post("/api/films/{tmdb_id}/ai")
async def film_ai_start(tmdb_id: int, request: Request, response: Response, db: Session = Depends(get_db)):
    """Called by the page once it has loaded, and again while a guide is being written.
    Idempotent: it starts the pipeline only if the film is eligible and nobody is running it,
    carries on a job that stopped part-way, and otherwise just reports where the guide is.
    One job per film at a time; a stopped one resumes at its next step."""
    response.headers["Cache-Control"] = NO_CACHE
    ext = _get_ext(db, tmdb_id)
    if ext is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Open the film page first.")
    g = _guide_of(db, ext)
    now = datetime.utcnow()
    # Cheap exits before anything that costs a TMDB call or a model call.
    if ext.guide_off or not film_ai.can_generate(db) or film_pipeline.covers_every_kind(db, ext.id):
        return _ai_reply(g)
    if g is not None:
        if g.status in film_pipeline.TERMINAL:
            return _ai_reply(g)
        if g.status == "generating" and g.lease_until and g.lease_until > now:
            return _ai_reply(g)  # someone is on it
        if g.status == "failed" and g.attempted_at and now - g.attempted_at < film_pipeline.FAILED_COOLDOWN:
            return _ai_reply(g)

    ratelimit.check(request, "film-ai", limit=40, window_seconds=60)
    film = await run_in_threadpool(_tmdb_details, tmdb_id)
    await film_pipeline.start_or_resume(db, ext, film, llm=film_llm.get_llm(), trigger="visit")
    return _ai_reply(_guide_of(db, ext))


@public.post("/api/submissions/film-feedback", status_code=status.HTTP_201_CREATED)
def submit_film_feedback(payload: schemas.FilmFeedbackCreate, request: Request, db: Session = Depends(get_db)):
    """"Report a problem" on a film's page, or "can't find it" in the search. Goes to the admin
    inbox only -- never to the AI, never shown publicly. A report needs no words: its one field
    ("What's wrong?") is optional. (A better question goes through "Improve this question".)"""
    # A filled honeypot is a bot: look successful, store nothing.
    if payload.website:
        return {"ok": True}
    ratelimit.check(request, "film-feedback", limit=5, window_seconds=60)

    message, title = _clean(payload.message), _clean(payload.film_title)
    if payload.type == "not_found" and not title:
        raise HTTPException(422, "Tell us the film's title.")
    if payload.type == "something_off" and not (payload.tmdb_id or title):
        raise HTTPException(422, "Say which film.")

    ext = _get_ext(db, payload.tmdb_id) if payload.tmdb_id else None
    db.add(models.FilmFeedback(
        external_film_id=ext.id if ext else None,
        tmdb_id=payload.tmdb_id,
        film_title=title,
        type=payload.type,
        message=message,
        film_year_typed=_clean(payload.film_year_typed),
        email=_clean(payload.email),
    ))
    db.commit()
    if payload.type == "something_off":  # the red light: LGN is told; the page stays as it is
        page = request.headers.get("referer") or (f"?view=film&tmdb={payload.tmdb_id}" if payload.tmdb_id else "")
        notify.alert(
            f"LGN Library: a page was reported ({title or payload.tmdb_id or 'a film'})",
            f"Film: {title or 'unknown'}" + (f", TMDB {payload.tmdb_id}" if payload.tmdb_id else "") + "\n"
            f"Page: {page or 'unknown'}\n"
            f"What's wrong: {message or '(no reason given)'}\n\n"
            "The page stays as it is. Open the admin: Films and questions > Review queue.",
        )
    return {"ok": True}


# ------------------------------------------------------------------ admin


def _live_title(tmdb_id: int) -> tuple:
    try:
        film = tmdb.details(tmdb_id)
        return film["title"], film.get("year")
    except Exception:  # noqa: BLE001 -- a title is a nicety; the row still lists
        return None, None


def _version(ext: models.ExternalFilm, kinds: set) -> Optional[str]:
    """The most specific version among the kinds the film has rows of."""
    tiers = [getattr(ext, f"{k}_tier") for k in KIND_ORDER if k in kinds]
    return max(tiers, key=TIER_RANK.__getitem__) if tiers else None


FILM_FILTERS = ("all", "ai", "lgn", "filmmaker", "none")
PAGE_SIZE = 50


@router.get("/api/admin/films", response_model=schemas.AdminFilmList)
def admin_list_films(q: str = "", filter: str = "all", offset: int = 0, limit: int = PAGE_SIZE,
                     db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    """Every film a visitor has opened (or LGN added), newest first, a page at a time: by its title (the stored
    one), and by its guide's version ("none": no guide of its own). A film that is one of LGN's stories is
    listed with the stories instead. Titles older than TITLE_MAX_AGE are refreshed from TMDB as they are listed."""
    if filter not in FILM_FILTERS:
        raise HTTPException(422, f"filter is one of {', '.join(FILM_FILTERS)}.")
    linked = set(_linked_stories(db))
    films = [f for f in db.query(models.ExternalFilm).order_by(models.ExternalFilm.created_at.desc(), models.ExternalFilm.id.desc())
             if f.tmdb_id not in linked]
    needle = _norm(q)
    if needle:
        films = [f for f in films if needle in _norm(f.title) or needle == str(f.tmdb_id)]
    kinds: dict = {}
    for film_id, kind in db.query(models.FilmPrompt.external_film_id, models.FilmPrompt.kind).distinct():
        kinds.setdefault(film_id, set()).add(kind)
    versions = {f.id: _version(f, kinds.get(f.id, set())) for f in films}
    counts = {key: sum(1 for f in films if key == "all" or (versions[f.id] or "none") == key) for key in FILM_FILTERS}
    if filter != "all":
        films = [f for f in films if (versions[f.id] or "none") == filter]
    page = films[max(0, offset):max(0, offset) + max(1, min(limit, 1000))]

    now = datetime.utcnow()
    stale = [f for f in page if not f.title_checked_at or now - f.title_checked_at > TITLE_MAX_AGE]
    if stale and tmdb.is_available():
        with ThreadPoolExecutor(max_workers=8) as pool:
            for f, (title, year) in zip(stale, pool.map(_live_title, [f.tmdb_id for f in stale])):
                if title:
                    _remember_title(f, {"title": title, "year": year})
        db.commit()

    guides = {g.external_film_id: g for g in db.query(models.FilmGuide).filter(
        models.FilmGuide.external_film_id.in_([f.id for f in page])).all()} if page else {}
    return schemas.AdminFilmList(
        total=len(films), counts=counts,
        films=[
            schemas.AdminFilmRow(
                id=f.id, tmdb_id=f.tmdb_id, title=f.title, year=f.year, guide_off=f.guide_off,
                guide_status=guides[f.id].status if f.id in guides else "none",
                tags=(guides[f.id].tags or []) if f.id in guides else [],
                version=versions[f.id],
            )
            for f in page
        ],
    )


@router.get("/api/admin/films/search", response_model=schemas.FilmSearchResponse)
def admin_search_films(q: str = "", _: bool = Depends(require_admin)):
    """TMDB search for adding a film, or for linking a story to its TMDB film (no LGN stories, no CDN)."""
    if not tmdb.is_available():
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "TMDB_API_KEY is not set.")
    try:
        hits = tmdb.search(q)
    except tmdb.TmdbError as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, f"TMDB: {exc.kind.replace('_', ' ')}.")
    return schemas.FilmSearchResponse(results=[schemas.FilmSearchResult(source="tmdb", **h) for h in hits])


@router.get("/api/admin/tmdb-films/{tmdb_id}")
def admin_tmdb_film(tmdb_id: int, _: bool = Depends(require_admin)):
    """A TMDB film's title and year, live (for the film a story is linked to). Stores nothing."""
    film = _tmdb_details(tmdb_id)
    return {"tmdb_id": film["tmdb_id"], "title": film["title"], "year": film.get("year")}


@router.post("/api/admin/films", response_model=schemas.AdminFilmDetail, status_code=status.HTTP_201_CREATED)
def admin_add_film(body: schemas.AdminFilmCreate, db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    film = _tmdb_details(body.tmdb_id)
    if film.get("adult"):
        raise HTTPException(422, "Adult titles can't be added.")
    if _lgn_capsule_for(db, body.tmdb_id) is not None:
        raise HTTPException(409, "That film is one of LGN's stories: open it with the stories.")
    ext = _get_or_create_ext(db, body.tmdb_id)
    _remember_title(ext, film)
    db.commit()
    return _admin_detail(db, ext, film)


def _admin_ext(db: Session, tmdb_id: int) -> models.ExternalFilm:
    ext = _get_ext(db, tmdb_id)
    if ext is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "That film hasn't been added yet.")
    return ext


def _admin_guide(db: Session, ext: models.ExternalFilm, *, empty_ok: bool = False) -> Optional[schemas.AdminGuide]:
    """The film's pipeline state for the admin. A film with no guide row yet is None, or (for the review
    queue, where a film can be there only because a viewer reported its page) an empty guide with its reports."""
    g = _guide_of(db, ext)
    if g is None and not empty_ok:
        return None
    if g is None:
        g = models.FilmGuide(status="none", stage="research")
    reports = (
        db.query(models.FilmFeedback)
        .filter(models.FilmFeedback.tmdb_id == ext.tmdb_id, models.FilmFeedback.type == "something_off",
                models.FilmFeedback.status != "resolved")
        .order_by(models.FilmFeedback.created_at.desc()).all()
    )
    runs, cost = db.query(func.count(models.FilmAiRun.id), func.sum(models.FilmAiRun.cost_usd)).filter(
        models.FilmAiRun.external_film_id == ext.id).one()
    return schemas.AdminGuide(
        status=g.status, stage=g.stage, held_reason=g.held_reason, tags=g.tags or [], prompt_versions=g.prompt_versions,
        brief=g.brief, guide=g.guide, review=g.review, lgn_cleared=g.lgn_cleared or [], guide_edited_at=g.guide_edited_at,
        rating_override=g.rating_override, stand_taking_note=g.stand_taking_note, watch_note=g.watch_note,
        reports=[schemas.FilmFeedbackOut.model_validate(r) for r in reports],
        runs=runs or 0, cost_usd=cost,
    )


def _admin_detail(db: Session, ext: models.ExternalFilm, film: Optional[dict]) -> schemas.AdminFilmDetail:
    if film is None and tmdb.is_available():
        try:
            film = tmdb.details(ext.tmdb_id)
        except tmdb.TmdbError:
            film = None
    if film:
        _remember_title(ext, film)
        db.commit()
    rows = _rows(db, ext.id)
    return schemas.AdminFilmDetail(
        id=ext.id,
        tmdb_id=ext.tmdb_id,
        title=ext.title,
        year=ext.year,
        film=_detail_out(film, ext, None) if film else None,
        guide_off=ext.guide_off,
        care_note_shown=ext.care_note_shown,
        care_note=ext.care_note,
        logline=ext.logline,
        interview_url=ext.interview_url,
        bts_filmmaker=ext.bts_filmmaker,
        bts_intention=ext.bts_intention,
        bts_process=ext.bts_process,
        reflections=_out(rows, "reflect"),
        practices=_out(rows, "practice"),
        reflect_tier=ext.reflect_tier,
        practice_tier=ext.practice_tier,
        guide=_admin_guide(db, ext),
    )


@router.get("/api/admin/films/{tmdb_id}", response_model=schemas.AdminFilmDetail)
def admin_get_film(tmdb_id: int, db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    return _admin_detail(db, _admin_ext(db, tmdb_id), None)


@router.patch("/api/admin/films/{tmdb_id}", response_model=schemas.AdminFilmDetail)
def admin_update_film(tmdb_id: int, body: schemas.AdminFilmUpdate, db: Session = Depends(get_db),
                      _: bool = Depends(require_admin)):
    ext = _admin_ext(db, tmdb_id)
    data = body.model_dump(exclude_unset=True)
    if data.get("guide_off") is not None:
        ext.guide_off = data["guide_off"]
    if "care_note_shown" in data:  # null: automatic
        ext.care_note_shown = data["care_note_shown"]
    for key in ("care_note", "logline", "bts_filmmaker", "bts_intention", "bts_process"):
        if key in data:
            setattr(ext, key, _clean(data[key]))
    if "interview_url" in data:
        link = _clean(data["interview_url"])
        if link and not link.lower().startswith(("https://", "http://")):
            raise HTTPException(status_code=422, detail="Use the full link, starting with https://")
        ext.interview_url = link
    for kind in KIND_ORDER:
        if data.get(f"{kind}_tier"):
            setattr(ext, f"{kind}_tier", data[f"{kind}_tier"])
    db.commit()
    return _admin_detail(db, ext, None)


@router.delete("/api/admin/films/{tmdb_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_film(tmdb_id: int, db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    """Forget LGN's settings and writing for a film (it reverts to universal)."""
    ext = _admin_ext(db, tmdb_id)
    # Postgres does the rest through the foreign keys. SQLite (a bare development server) doesn't enforce
    # them, so this does too: a film's leftovers would otherwise go to whichever film is given its freed id.
    for model in (models.FilmPrompt, models.FilmGuide):
        db.query(model).filter(model.external_film_id == ext.id).delete()
    # What a film cost and what visitors said about it outlive it, detached (ON DELETE SET NULL).
    for model in (models.FilmAiRun, models.FilmFeedback):
        db.query(model).filter(model.external_film_id == ext.id).update({"external_film_id": None})
    db.delete(ext)
    db.commit()


@router.delete("/api/admin/films/{tmdb_id}/ai", response_model=schemas.AdminFilmDetail)
def admin_delete_ai(tmdb_id: int, db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    """Start the film's guide over: the next visit (or "Run now") researches and writes it afresh.
    The doc has no rerolls for visitors; this is LGN's own, for a guide that should be redone.
    The film's AI-started rows go with it; LGN's notes, its restore and any kind LGN has moved
    past AI-started stay. A guide LGN has edited by hand is never thrown away."""
    ext = _admin_ext(db, tmdb_id)
    g = _guide_of(db, ext)
    if g is not None:
        if g.guide_edited_at:
            raise HTTPException(status.HTTP_409_CONFLICT, "LGN has edited this guide by hand. Generation never overwrites an edit.")
        film_pipeline.drop_ai_rows(db, g)
        g.status, g.stage, g.failures, g.lease_until, g.run_id = "none", "research", 0, None, None
        g.brief = g.guide = g.review = g.tags = g.prompt_versions = g.held_reason = None
        db.commit()
    return _admin_detail(db, ext, None)


# --- the film's own guide, edited as a story's ---


def _check_prompt(kind: str, content: Optional[str], steps: Optional[str]) -> None:
    if kind == "reflect" and not (content or "").strip():
        raise HTTPException(422, "A Reflect question needs its question text.")
    if kind == "practice" and not (steps or "").strip():
        raise HTTPException(422, "A practice needs its text.")


def _edited(db: Session, ext: models.ExternalFilm, kind: str) -> None:
    """A change to an AI-started kind is LGN's own words: from now on the guide is never thrown away."""
    if getattr(ext, f"{kind}_tier") == "ai":
        g = _guide_of(db, ext)
        if g is not None:
            g.guide_edited_at = datetime.utcnow()


def _prompt_or_404(db: Session, item_id: int) -> models.FilmPrompt:
    row = db.query(models.FilmPrompt).filter(models.FilmPrompt.id == item_id).first()
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "That question or practice isn't there any more.")
    return row


@router.post("/api/admin/films/{tmdb_id}/prompts/{kind}", response_model=schemas.FilmPromptOut,
             status_code=status.HTTP_201_CREATED)
def admin_add_prompt(tmdb_id: int, kind: schemas.PromptKind, body: schemas.AdminFilmPromptCreate,
                     db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    """A question or practice added to the film's own guide, after the others in its circle. The first a
    kind gets, with no AI-started guide before it, is LGN's own writing: that kind becomes version LGN."""
    ext = _admin_ext(db, tmdb_id)
    reflect = kind == "reflect"
    _check_prompt(kind, body.content, body.steps)
    same = [r for r in _rows(db, ext.id) if r.kind == kind]
    if not same:
        setattr(ext, f"{kind}_tier", "lgn")
    _edited(db, ext, kind)
    row = models.FilmPrompt(
        external_film_id=ext.id, kind=kind, dimension=body.dimension,
        position=max((r.position for r in same if r.dimension == body.dimension), default=0) + 1,
        title=_clean(body.title) or f"{body.dimension.capitalize()} {'question' if reflect else 'practice'}",
        content=_clean(body.content) if reflect else None,
        steps=None if reflect else _clean(body.steps),
        tips=None if reflect else _clean(body.tips),
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


@router.patch("/api/admin/film-prompts/{item_id}", response_model=schemas.FilmPromptOut)
def admin_update_prompt(item_id: int, body: schemas.AdminFilmPromptUpdate, db: Session = Depends(get_db),
                        _: bool = Depends(require_admin)):
    row = _prompt_or_404(db, item_id)
    data = body.model_dump(exclude_unset=True)
    for key in ("title", "content", "steps", "tips"):
        if key in data:
            setattr(row, key, _clean(data[key]))
    if data.get("position") is not None:
        row.position = data["position"]
    _check_prompt(row.kind, row.content, row.steps)
    if data.keys() - {"position"}:
        _edited(db, row.film, row.kind)
    db.commit()
    db.refresh(row)
    return row


@router.delete("/api/admin/film-prompts/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_prompt(item_id: int, db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    """With a kind's last row gone, the film is on Universal for it."""
    row = _prompt_or_404(db, item_id)
    _edited(db, row.film, row.kind)
    db.delete(row)
    db.commit()


# --- inbox ---


@router.get("/api/admin/film-feedback", response_model=List[schemas.FilmFeedbackOut])
def admin_list_feedback(status_filter: Optional[str] = None, types: Optional[str] = None, tmdb_id: Optional[int] = None,
                        db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    """The film inbox. `types` (comma separated) narrows it: the admin's Inbox asks for "can't find it",
    and a film's Submissions tab for its reports ("Report a problem"), with its `tmdb_id`."""
    q = db.query(models.FilmFeedback)
    if tmdb_id is not None:
        q = q.filter(models.FilmFeedback.tmdb_id == tmdb_id)
    if status_filter in ("new", "reviewed", "resolved"):
        q = q.filter(models.FilmFeedback.status == status_filter)
    wanted = [t for t in (types or "").split(",") if t in ("something_off", "not_found")]
    if wanted:
        q = q.filter(models.FilmFeedback.type.in_(wanted))
    return q.order_by(models.FilmFeedback.created_at.desc(), models.FilmFeedback.id.desc()).limit(500).all()


@router.patch("/api/admin/film-feedback/{item_id}", response_model=schemas.FilmFeedbackOut)
def admin_update_feedback(item_id: int, body: schemas.FilmFeedbackUpdate, db: Session = Depends(get_db),
                          _: bool = Depends(require_admin)):
    row = db.query(models.FilmFeedback).filter(models.FilmFeedback.id == item_id).first()
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Feedback not found.")
    row.status = body.status
    db.commit()
    db.refresh(row)
    return row


@router.delete("/api/admin/film-feedback/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_feedback(item_id: int, db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    row = db.query(models.FilmFeedback).filter(models.FilmFeedback.id == item_id).first()
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Feedback not found.")
    db.delete(row)
    db.commit()


# ------------------------------------------------------------ review queue

# What the admin lists by default (the doc's Admin MVP): held films, films whose guide failed review and so
# stayed on Universal, and excluded films. Any other status is one filter away.
def _in_queue(g: Optional[models.FilmGuide]) -> bool:
    return g is not None and (g.status in ("held", "excluded") or (g.status == "universal_only" and g.held_reason == "failed_review"))


def _guide_or_404(db: Session, tmdb_id: int) -> tuple:
    ext = _admin_ext(db, tmdb_id)
    g = _guide_of(db, ext)
    if g is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "This film has no guide yet.")
    return ext, g


@router.get("/api/admin/film-review", response_model=List[schemas.AdminReviewItem])
def admin_review_queue(status_filter: Optional[str] = None, tag: Optional[str] = None,
                       db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    """What needs a person: held films, guides that failed review, excluded films, and films with an open
    report, reports first. `status_filter`: "reported", "all", or one status (published, excluded...) to
    browse the rest, for instance to spot-check the tagged guides."""
    reports = dict(
        db.query(models.FilmFeedback.tmdb_id, func.count(models.FilmFeedback.id))
        .filter(models.FilmFeedback.type == "something_off", models.FilmFeedback.status != "resolved",
                models.FilmFeedback.tmdb_id.isnot(None))
        .group_by(models.FilmFeedback.tmdb_id).all()
    )
    rows = [
        (g, ext, reports.get(ext.tmdb_id, 0))
        for g, ext in db.query(models.FilmGuide, models.ExternalFilm)
        .join(models.ExternalFilm, models.FilmGuide.external_film_id == models.ExternalFilm.id).all()
    ]
    # A film with an open report but no guide still belongs in the queue.
    known = {ext.tmdb_id for _g, ext, _n in rows}
    for tmdb_id, count in reports.items():
        if tmdb_id not in known:
            ext = _get_ext(db, tmdb_id)
            if ext is not None:
                rows.append((None, ext, count))

    def wanted(g, n):
        status_ = g.status if g else "none"
        if status_filter == "all":
            return True
        if status_filter == "reported":
            return n > 0
        if status_filter:
            return status_ == status_filter
        return n > 0 or _in_queue(g)

    order = {"held": 0, "universal_only": 1, "excluded": 2}
    kept = [(g, ext, n) for g, ext, n in rows if wanted(g, n) and (not tag or tag in ((g.tags if g else None) or []))]
    kept.sort(key=lambda r: (-r[2], order.get(r[0].status if r[0] else "", 2), -(r[1].updated_at or datetime.min).timestamp()))
    missing = [ext for _g, ext, _n in kept if not ext.title]
    if missing and tmdb.is_available():
        with ThreadPoolExecutor(max_workers=8) as pool:
            for ext, (title, year) in zip(missing, pool.map(_live_title, [ext.tmdb_id for ext in missing])):
                if title:
                    _remember_title(ext, {"title": title, "year": year})
        db.commit()
    titles = [(ext.title, ext.year) for _g, ext, _n in kept]
    return [
        schemas.AdminReviewItem(
            tmdb_id=ext.tmdb_id, title=t[0], year=t[1], status=g.status if g else "none", held_reason=g.held_reason if g else None,
            tags=(g.tags or []) if g else [], reports=n, updated_at=(g.updated_at if g else ext.updated_at),
        )
        for (g, ext, n), t in zip(kept, titles)
    ]


@router.get("/api/admin/film-review/{tmdb_id}", response_model=schemas.AdminGuide)
def admin_review_detail(tmdb_id: int, db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    return _admin_guide(db, _admin_ext(db, tmdb_id), empty_ok=True)


REVIEW_ACTIONS = ("publish", "confirm", "clear", "restore", "exclude", "run")


@router.post("/api/admin/film-review/{tmdb_id}/{action}", response_model=schemas.AdminGuide)
async def admin_review_action(tmdb_id: int, action: str, body: Optional[schemas.AdminReviewAction] = None,
                              db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    """What LGN decides in the review queue: publish a guide that failed review; confirm a harmful film;
    clear a false flag; restore an excluded film; exclude one; or run the pipeline now. Clear and restore
    send the film back through the pipeline, from its saved brief, and run it here, so the result is on screen."""
    if action not in REVIEW_ACTIONS:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Unknown action.")
    if action == "exclude":  # a film that was never visited has no guide row yet
        ext = _admin_ext(db, tmdb_id)
        g = film_pipeline.get_or_create_guide(db, ext)
    else:
        ext, g = _guide_or_404(db, tmdb_id)
    try:
        if action == "exclude":
            film_pipeline.exclude(db, g)
        elif action == "publish":
            film_pipeline.publish(db, g)
        elif action == "confirm":
            title, _year = await run_in_threadpool(_live_title, tmdb_id)
            film_pipeline.confirm_harmful(db, g, title or "This film")
        elif action == "clear":
            film_pipeline.clear_flag(db, g)
        elif action == "restore":
            film_pipeline.restore(db, g, (body.rating if body else None) or "LGN")
        elif g.status not in ("none", "failed", "generating"):
            raise ValueError(f"A film that is {g.status.replace('_', ' ')} has nothing to run. Start it over first.")
    except ValueError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, str(exc))
    if action in ("clear", "restore", "run"):
        llm = film_llm.get_llm()
        if llm is None:
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "No model is set up on this server (see ANTHROPIC_API_KEY).")
        film = await run_in_threadpool(_tmdb_details, tmdb_id)
        # Taking the lease may have to wait for an earlier job's to lapse: an admin asking again is fine.
        g.lease_until = None
        db.commit()
        await film_pipeline.start_or_resume(db, ext, film, llm=llm, trigger=action if action in ("clear", "restore") else "admin")
    return _admin_guide(db, ext)


@router.patch("/api/admin/film-review/{tmdb_id}/guide", response_model=schemas.AdminGuide)
def admin_guide_notes(tmdb_id: int, body: schemas.AdminGuideEdit, db: Session = Depends(get_db),
                     _: bool = Depends(require_admin)):
    """LGN's own fields on the guide: the Watch page note and the stand-taking note."""
    ext, g = _guide_or_404(db, tmdb_id)
    fields = body.model_dump(exclude_unset=True)
    if "watch_note" in fields:
        g.watch_note = _clean(fields["watch_note"])
    if "stand_taking_note" in fields:
        g.stand_taking_note = _clean(fields["stand_taking_note"])
    db.commit()
    return _admin_guide(db, ext)


# --------------------------------------------------- prompts, run log, cost


def _prompt_list(db: Session, name: str) -> List[models.FilmAiPrompt]:
    if name not in film_prompt_store.NAMES:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Unknown prompt.")
    return film_prompt_store.versions(db, name)


@router.get("/api/admin/film-ai/prompts", response_model=dict)
def admin_ai_prompts(db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    """The three prompts, every version of each, newest first. The active one is what new
    guides use; each guide records the versions that made it."""
    return {name: [schemas.AdminAiPrompt.model_validate(r).model_dump(mode="json") for r in _prompt_list(db, name)]
            for name in film_prompt_store.NAMES}


@router.put("/api/admin/film-ai/prompts/{name}", response_model=List[schemas.AdminAiPrompt])
def admin_save_ai_prompt(name: str, body: schemas.AdminAiPromptSave, db: Session = Depends(get_db),
                         _: bool = Depends(require_admin)):
    """Save new wording: it becomes the next version, and the active one. No deploy."""
    _prompt_list(db, name)
    try:
        film_prompt_store.save_version(db, name, body.body, body.note)
    except ValueError as exc:
        raise HTTPException(422, str(exc))
    return _prompt_list(db, name)


@router.post("/api/admin/film-ai/prompts/{name}/activate/{version}", response_model=List[schemas.AdminAiPrompt])
def admin_activate_ai_prompt(name: str, version: int, db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    _prompt_list(db, name)
    try:
        film_prompt_store.activate(db, name, version)
    except LookupError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(exc))
    return _prompt_list(db, name)


def _models_view(db: Session, offered: Optional[list]) -> dict:
    """What the admin's model picker shows: each slot's pick, default and what runs now; the efforts; and the
    models to choose from, with their prices (Anthropic's list when it can be asked, and those we know prices
    for), cheapest first."""
    ids = set(film_llm.ANTHROPIC_PRICES) | set(offered or [])
    available = []
    for model_id in ids:
        price = film_llm.anthropic_price(model_id)
        available.append({"id": model_id, "input": price[0] if price else None, "output": price[1] if price else None,
                          "offered": offered is None or model_id in offered})
    available.sort(key=lambda m: (m["output"] is None, m["output"] or 0.0, m["id"]))
    return {"slots": film_models.summary(db), "efforts": list(film_llm.EFFORTS), "available": available,
            "listed": offered is not None}


async def _offered() -> Optional[list]:
    """Anthropic's list of models, or None when it can't be asked (no key, no network)."""
    if not film_llm.anthropic_credentials():
        return None
    try:
        return await run_in_threadpool(film_llm.offered_models)
    except Exception:  # noqa: BLE001 -- the picker still works from the price table
        return None


def _picks(slots: dict) -> dict:
    unknown = set(slots) - set(film_models.SLOTS)
    if unknown:
        raise HTTPException(422, f"Unknown step {', '.join(sorted(unknown))}: use {', '.join(film_models.SLOTS)}.")
    return {k: v.model_dump() for k, v in slots.items()}


@router.get("/api/admin/film-ai/models", response_model=dict)
async def admin_ai_models(db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    return _models_view(db, await _offered())


@router.put("/api/admin/film-ai/models", response_model=dict)
async def admin_save_ai_models(body: schemas.AdminModelPicks, db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    """Choose the model and effort for each step. Takes effect for the next model call: no deploy."""
    try:
        film_models.save(db, _picks(body.slots))
    except ValueError as exc:
        raise HTTPException(422, str(exc))
    return _models_view(db, await _offered())


@router.post("/api/admin/film-ai/dry-run", response_model=dict)
async def admin_ai_dry_run(body: schemas.AdminDryRun, db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    """Take one film through the pipeline with the prompts in use and the chosen models (`slots` laid over the
    saved picks for this run only). Nothing is saved, nobody is emailed, and it doesn't count against the
    month: the guide, the review and the cost come back to read. A run takes one to four minutes."""
    llm = film_llm.get_llm()
    if llm is None:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "No model is set up on this server (see ANTHROPIC_API_KEY).")
    film = await run_in_threadpool(_tmdb_details, body.tmdb_id)
    if film_eligibility.is_excluded(film):
        raise HTTPException(422, "This film is excluded by its rating (or TMDB marks it adult): no model would be called.")
    result = await film_ai.dry_run(db, film, llm, _picks(body.slots))
    # The steps without what was sent and received (the guide and review are returned on their own).
    result["steps"] = [{k: v for k, v in st.items() if k not in ("input", "output", "failed_draft", "meta")}
                       | {"thinking_tokens": (st.get("meta") or {}).get("thinking_tokens")} for st in result["steps"]]
    return result


@router.get("/api/admin/film-ai/runs", response_model=List[schemas.AdminAiRun])
def admin_ai_runs(tmdb_id: Optional[int] = None, full: bool = False, limit: int = 50,
                  db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    """The generation log, newest first: how any guide came to be. `full` adds each step's input
    and output (large); without it a row is its totals."""
    q = db.query(models.FilmAiRun)
    if tmdb_id is not None:
        q = q.filter(models.FilmAiRun.tmdb_id == tmdb_id)
    out = []
    for run in q.order_by(models.FilmAiRun.started_at.desc(), models.FilmAiRun.id.desc()).limit(max(1, min(limit, 200))).all():
        item = schemas.AdminAiRun.model_validate(run)
        if not full:
            item.steps = [{k: v for k, v in step.items() if k not in ("input", "output", "failed_draft", "meta")}
                          for step in (run.steps or [])]
        out.append(item)
    return out


@router.get("/api/admin/film-ai/cost", response_model=dict)
def admin_ai_cost(db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    """What the Library costs to grow: runs, tokens, searches and cost, for today, the last seven
    days and all time. A run's cost is what the model service reported; a run it didn't report for
    is counted in `without_cost` rather than guessed."""
    now = datetime.utcnow()
    midnight = now.replace(hour=0, minute=0, second=0, microsecond=0)

    def totals(since: Optional[datetime]) -> dict:
        q = db.query(
            func.count(models.FilmAiRun.id), func.coalesce(func.sum(models.FilmAiRun.tokens_in), 0),
            func.coalesce(func.sum(models.FilmAiRun.tokens_out), 0), func.coalesce(func.sum(models.FilmAiRun.searches), 0),
            func.sum(models.FilmAiRun.cost_usd), func.count(models.FilmAiRun.cost_usd),
        )
        if since is not None:
            q = q.filter(models.FilmAiRun.started_at >= since)
        runs, tin, tout, searches, cost, with_cost = q.one()
        return {"runs": runs, "tokens_in": int(tin), "tokens_out": int(tout), "searches": int(searches),
                "cost_usd": cost, "without_cost": runs - with_cost,
                "average_cost_usd": (cost / with_cost) if with_cost and cost is not None else None}

    cap = film_pipeline.monthly_cap(db)
    return {"today": totals(midnight), "last_7_days": totals(now - timedelta(days=7)), "all_time": totals(None),
            "monthly_cap": cap, "monthly_cap_default": settings.FILM_AI_MONTHLY_CAP,
            "monthly_cap_source": "admin" if cap_is_set(db) else "default",
            "started_this_month": film_pipeline.runs_this_month(db, now),
            "allowed_so_far": film_pipeline.monthly_allowance(now, cap)}


def cap_is_set(db: Session) -> bool:
    return db.query(models.SiteSetting).filter(models.SiteSetting.key == film_pipeline.CAP_KEY).first() is not None


@router.put("/api/admin/film-ai/cap", response_model=dict)
def admin_set_ai_cap(body: schemas.AdminMonthlyCap, db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    """LGN's monthly cap (new films visitors may start a job for); null goes back to FILM_AI_MONTHLY_CAP.
    It applies from the next visit, with no deploy."""
    try:
        film_pipeline.set_monthly_cap(db, body.monthly_cap)
    except ValueError as exc:
        raise HTTPException(422, str(exc))
    return admin_ai_cost(db, True)


# ------------------------------------------------------------------ flag


@router.get("/api/features", response_model=Dict[str, bool])
def public_features(response: Response, db: Session = Depends(get_db)):
    """The flags the site reads ({"beyond_the_screen": true}). Never cached: a switch must take effect now."""
    response.headers["Cache-Control"] = NO_CACHE
    return features.public_flags(db)


def _flag_out(db: Session, key: str) -> schemas.AdminFlag:
    flag = features.FLAGS[key]
    return schemas.AdminFlag(
        key=key, label=flag.label, description=flag.description,
        enabled=features.enabled(db, key), source=features.source(db, key), default=flag.default(),
    )


@router.get("/api/admin/flags", response_model=List[schemas.AdminFlag])
def admin_list_flags(db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    """Every feature flag, for the admin's Feature flags page."""
    return [_flag_out(db, key) for key in features.FLAGS]


@router.put("/api/admin/flags/{key}", response_model=schemas.AdminFlag)
def admin_set_flag(key: str, body: schemas.AdminFlagUpdate, db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    """True / False sets the flag; null goes back to the server's default."""
    if key not in features.FLAGS:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such flag.")
    features.set_flag(db, key, body.enabled)
    return _flag_out(db, key)


router.include_router(public)
