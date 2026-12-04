"""Beyond the Screen: search any film, then Reflect and Practice on it.

Public:  /api/films/*  and  POST /api/submissions/film-feedback
Admin:   /api/admin/films*, /api/admin/film-prompts*, /api/admin/film-feedback*

Nothing from TMDB is stored: details are fetched live on every call and only
LGN's own settings and writing (external_films, film_prompts, film_feedback)
live in the database. See app/tmdb.py.

Which questions a film shows (resolved separately for Reflect and Practice):
  held            -> no page at all (LGN hid it)
  excluded        -> no page, and not in search: rated NC-17/X, TMDB-adult, or flagged
                     beyond_r by the research; LGN can restore it
  universal_only  -> Universal only
  otherwise       -> per kind, Universal (the site-wide guide, /api/guide, the same as every
                     story) is always offered, with the most specific guide beside it: the
                     film's own LGN guide once LGN has written that kind (the AI-started
                     guide goes away for it), else the AI-started guide once the pipeline
                     has published one.

A film in the pipeline's hold states (held, confirmed_harmful, kept_held) shows only its
note and a text box: no questions at all.
"""

from __future__ import annotations

import re
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.concurrency import run_in_threadpool
from sqlalchemy import func
from sqlalchemy.orm import Session

from app import features, film_ai, film_eligibility, film_llm, film_pipeline, film_prompt_store, models, notify, ratelimit, schemas, tmdb
from app.auth import require_admin
from app.config import settings
from app.database import get_db


def require_beyond_enabled(db: Session = Depends(get_db)) -> None:
    """Off means the feature does not exist for visitors: a plain 404, the same
    as any unknown address. Admin routes are not gated, so LGN can keep editing
    while it is off."""
    if not features.beyond_enabled(db):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not found.")


# Visitor-facing routes (gated by the switch) and admin routes (always on).
public = APIRouter(dependencies=[Depends(require_beyond_enabled)])
router = APIRouter()

# CDN hints (Vercel honours s-maxage). Short, because LGN's own settings
# (held, care note) ride along on the details response.
SEARCH_CACHE = "public, s-maxage=3600, stale-while-revalidate=86400"
DETAILS_CACHE = "public, s-maxage=300, stale-while-revalidate=3600"
# Where to watch changes slowly, and the answer is per region (the CDN keys on the query).
WATCH_CACHE = "public, s-maxage=3600, stale-while-revalidate=86400"
NO_CACHE = "no-store"

KIND_ORDER = ("reflect", "practice")
DIM_ORDER = {"self": 0, "neighbor": 1, "world": 2}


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


def _lgn_capsule_for(db: Session, title: str) -> Optional[int]:
    wanted = _norm(title)
    if not wanted:
        return None
    for capsule, film in _lgn_films(db):
        if _norm(film.title) == wanted or _norm(capsule.title) == wanted:
            return capsule.id
    return None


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


def _set(rows: List[models.FilmPrompt]) -> schemas.PromptSet:
    rows = _sorted(rows)
    return schemas.PromptSet(
        reflect=[schemas.FilmPromptOut.model_validate(r) for r in rows if r.kind == "reflect"],
        practice=[schemas.FilmPromptOut.model_validate(r) for r in rows if r.kind == "practice"],
    )


def _rows(db: Session, ext_id: Optional[int], source: str) -> List[models.FilmPrompt]:
    q = db.query(models.FilmPrompt).filter(models.FilmPrompt.source == source)
    q = q.filter(models.FilmPrompt.external_film_id.is_(None) if ext_id is None else models.FilmPrompt.external_film_id == ext_id)
    return q.all()


def _by_kind(rows, kind):
    return [r for r in rows if r.kind == kind]


def _guide_of(db: Session, ext: Optional[models.ExternalFilm]) -> Optional[models.FilmGuide]:
    return db.query(models.FilmGuide).filter_by(external_film_id=ext.id).first() if ext is not None else None


def _ai_status(g: Optional[models.FilmGuide]) -> str:
    """The guide's state in the page's simpler words: pending while a guide is being (or is
    about to be) written, ready once there is an AI-started guide to show."""
    status = g.status if g else "none"
    return {"none": "none", "generating": "pending", "failed": "pending", "published": "ready"}.get(status, "unavailable")


def _ai_reply(g: Optional[models.FilmGuide]) -> dict:
    return {"ai_status": _ai_status(g), "status": g.status if g else "none"}


def _decisions(db: Session, ids: List[int]) -> dict:
    """Search: which of these films LGN or the research has decided about.
    "hidden" never appears; "restored" is shown whatever its rating."""
    out: dict = {}
    if not ids:
        return out
    rows = (
        db.query(models.ExternalFilm.tmdb_id, models.ExternalFilm.handling, models.FilmGuide.status, models.FilmGuide.rating_override)
        .outerjoin(models.FilmGuide, models.FilmGuide.external_film_id == models.ExternalFilm.id)
        .filter(models.ExternalFilm.tmdb_id.in_(ids))
        .all()
    )
    for tmdb_id, handling, status_, override in rows:
        if handling == "held":
            out[tmdb_id] = "hidden"
        elif override:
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


def _guide_info(g: Optional[models.FilmGuide]) -> schemas.FilmGuideInfo:
    """What the page may know about a guide. Nothing internal: never why a film was held."""
    if g is None:
        return schemas.FilmGuideInfo()
    hold = {"held": "hold", "confirmed_harmful": "stand", "kept_held": "production_harm"}.get(g.status)
    note = {
        "hold": film_pipeline.HOLD_NOTE,
        "stand": g.stand_taking_note or film_pipeline.stand_taking_default("This film"),
        "production_harm": film_pipeline.PRODUCTION_HARM_NOTE,
    }.get(hold)
    guide = g.guide if g.status == "published" and g.guide and g.guide.get("generate") is True else None
    return schemas.FilmGuideInfo(
        status=g.status,
        hold=hold,
        hold_note=note,
        content_note=(guide or {}).get("content_note") or None if (guide or {}).get("show_content_note") else None,
        elevate_support=bool(guide and guide.get("elevate_support")),
        experimental=bool(not hold and (g.brief or {}).get("format") == "non_narrative"),
        watch_note=_clean(g.watch_note) if not hold else None,
        storyboard=bool(g.storyboard_enabled and not hold),
    )


def _detail_out(film: dict, ext: Optional[models.ExternalFilm], lgn_capsule_id: Optional[int],
                reveal: bool = False) -> schemas.FilmDetail:
    """The public view of a film. `reveal` (admin) shows a held film in full."""
    held = ext is not None and ext.handling == "held"
    if held and not reveal:  # nothing about the film beyond its name
        return schemas.FilmDetail(tmdb_id=film["tmdb_id"], title=film["title"], handling="held")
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
        handling=ext.handling if ext else "normal",
        care_note=ext.care_note if ext else None,
        logline=ext.logline if ext else None,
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
    lgn_titles = set()
    for capsule, film in _lgn_films(db):
        if needle and (needle in _norm(film.title) or needle in _norm(capsule.title)):
            lgn_titles.add(_norm(film.title))
            lgn_titles.add(_norm(capsule.title))
            results.append(schemas.FilmSearchResult(
                title=film.title or capsule.title, poster_url=film.thumbnail_url,
                source="lgn", capsule_id=capsule.id,
            ))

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
                if _norm(hit["title"]) in lgn_titles:
                    continue  # the LGN entry above stands in for it
                results.append(schemas.FilmSearchResult(source="tmdb", **hit))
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
    if _excluded(db, film, _get_ext(db, tmdb_id)):  # not found, as for any film that isn't here
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Film not found.")
    # Only a film TMDB confirmed (and that is included) gets a row, so random ids can't fill the table.
    ext = _get_or_create_ext(db, tmdb_id)
    lgn_id = _lgn_capsule_for(db, film["title"])
    response.headers["Cache-Control"] = DETAILS_CACHE
    return _detail_out(film, ext, lgn_id)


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
    ext = _get_ext(db, tmdb_id)
    if ext is not None and ext.handling == "held":  # no page, so nothing to watch
        raise HTTPException(status.HTTP_404_NOT_FOUND, "This film does not have a page.")
    data = _from_tmdb(tmdb.watch, tmdb_id, region)
    response.headers["Cache-Control"] = WATCH_CACHE
    return data


@public.get("/api/films/{tmdb_id}/prompts", response_model=schemas.FilmPromptsResponse)
def film_prompts(tmdb_id: int, response: Response, db: Session = Depends(get_db)):
    # Never cached: an admin edit must show on the next visit.
    response.headers["Cache-Control"] = NO_CACHE
    ext = _get_ext(db, tmdb_id)
    handling = ext.handling if ext else "normal"
    g = _guide_of(db, ext)
    if handling == "held" or (g is not None and g.status == "excluded" and not g.rating_override):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "This film does not have a page.")

    info = _guide_info(g)
    if info.hold:  # held: its note and a text box, no questions at all
        return schemas.FilmPromptsResponse(
            handling=handling, default_sources={k: "universal" for k in KIND_ORDER}, default=schemas.PromptSet(),
            ai=None, ai_status=_ai_status(g), guide=info,
        )

    # Universal's text is the site-wide guide (/api/guide), which the page reads itself and always
    # offers; this sends only what is this film's own. Once LGN has written a kind's guide it is the
    # most specific one and the AI-started guide goes away for that kind (Universal stays beside it).
    # A kind LGN hasn't written keeps the choice of Universal and the AI-started guide.
    lgn = _rows(db, ext.id, "lgn") if ext and handling == "normal" else []
    sources = {k: "lgn" if _by_kind(lgn, k) else "universal" for k in KIND_ORDER}
    own = _set([r for k in KIND_ORDER for r in _by_kind(lgn, k)])
    open_kinds = [k for k in KIND_ORDER if sources[k] != "lgn"]
    ai = None
    if handling == "normal" and g is not None and g.status == "published" and open_kinds:
        rows = [schemas.FilmPromptOut(**r) for r in film_pipeline.guide_rows(g.guide) if r["kind"] in open_kinds]
        ai = schemas.PromptSet(
            reflect=[r for r in rows if r.kind == "reflect"], practice=[r for r in rows if r.kind == "practice"],
        )
    return schemas.FilmPromptsResponse(
        handling=handling, default_sources=sources, default=own, ai=ai, ai_status=_ai_status(g), guide=info,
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
    if ext.handling != "normal" or not film_ai.can_generate() or film_ai.lgn_covers_every_kind(db, ext.id):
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
    """A suggestion, "something's off", or "can't find it". Goes to the admin
    inbox only -- never to the AI, never shown publicly."""
    # A filled honeypot is a bot: look successful, store nothing.
    if payload.website:
        return {"ok": True}
    ratelimit.check(request, "film-feedback", limit=5, window_seconds=60)

    message, suggested = _clean(payload.message), _clean(payload.suggested_text)
    title = _clean(payload.film_title)
    if payload.type == "not_found":
        if not title:
            raise HTTPException(422, "Tell us the film's title.")
    elif not (message or suggested):
        raise HTTPException(422, "Write a few words first.")

    ext = _get_ext(db, payload.tmdb_id) if payload.tmdb_id else None
    db.add(models.FilmFeedback(
        external_film_id=ext.id if ext else None,
        tmdb_id=payload.tmdb_id,
        film_title=title,
        type=payload.type,
        kind=payload.kind,
        dimension=payload.dimension,
        message=message,
        suggested_text=suggested,
        film_year_typed=_clean(payload.film_year_typed),
        email=_clean(payload.email),
    ))
    db.commit()
    if payload.type == "something_off":  # the red light: LGN is told; the page stays as it is
        notify.alert(
            f"LGN Library: a page was reported ({title or payload.tmdb_id or 'a film'})",
            f"{message or suggested or '(no text)'}\n\nOpen the admin: Films and questions > Review queue.",
        )
    return {"ok": True}


# ------------------------------------------------------------------ admin


def _live_title(tmdb_id: int) -> tuple:
    try:
        film = tmdb.details(tmdb_id)
        return film["title"], film.get("year")
    except Exception:  # noqa: BLE001 -- a title is a nicety; the row still lists
        return None, None


@router.get("/api/admin/films", response_model=List[schemas.AdminFilmRow])
def admin_list_films(db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    films = db.query(models.ExternalFilm).order_by(models.ExternalFilm.updated_at.desc()).all()
    counts = dict(
        db.query(models.FilmPrompt.external_film_id, func.count(models.FilmPrompt.id))
        .filter(models.FilmPrompt.source == "lgn")
        .group_by(models.FilmPrompt.external_film_id)
        .all()
    )
    guides = {g.external_film_id: g for g in db.query(models.FilmGuide).all()}
    with ThreadPoolExecutor(max_workers=8) as pool:
        titles = list(pool.map(_live_title, [f.tmdb_id for f in films])) if tmdb.is_available() else [(None, None)] * len(films)
    return [
        schemas.AdminFilmRow(
            id=f.id, tmdb_id=f.tmdb_id, title=t[0], year=t[1], handling=f.handling,
            has_care_note=bool(f.care_note), ai_status=_ai_status(guides.get(f.id)),
            guide_status=guides[f.id].status if f.id in guides else "none", tags=(guides[f.id].tags or []) if f.id in guides else [],
            lgn_prompt_count=counts.get(f.id, 0),
        )
        for f, t in zip(films, titles)
    ]


@router.get("/api/admin/films/search", response_model=schemas.FilmSearchResponse)
def admin_search_films(q: str = "", _: bool = Depends(require_admin)):
    """TMDB search for adding a film (no LGN capsules, no CDN)."""
    if not tmdb.is_available():
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "TMDB_API_KEY is not set.")
    try:
        hits = tmdb.search(q)
    except tmdb.TmdbError as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, f"TMDB: {exc.kind.replace('_', ' ')}.")
    return schemas.FilmSearchResponse(results=[schemas.FilmSearchResult(source="tmdb", **h) for h in hits])


@router.post("/api/admin/films", response_model=schemas.AdminFilmDetail, status_code=status.HTTP_201_CREATED)
def admin_add_film(body: schemas.AdminFilmCreate, db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    film = _tmdb_details(body.tmdb_id)
    if film.get("adult"):
        raise HTTPException(422, "Adult titles can't be added.")
    ext = _get_or_create_ext(db, body.tmdb_id)
    return _admin_detail(db, ext, film)


def _admin_ext(db: Session, tmdb_id: int) -> models.ExternalFilm:
    ext = _get_ext(db, tmdb_id)
    if ext is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "That film hasn't been added yet.")
    return ext


def _admin_prompt(row: models.FilmPrompt) -> schemas.AdminPrompt:
    return schemas.AdminPrompt.model_validate(row)


def _admin_guide(db: Session, ext: models.ExternalFilm, *, empty_ok: bool = False) -> Optional[schemas.AdminGuide]:
    """The film's pipeline state for the admin. A film with no guide row yet is None, or (for the review
    queue, where a film can be there only because a viewer reported its page) an empty guide with its reports."""
    g = _guide_of(db, ext)
    if g is None and not empty_ok:
        return None
    if g is None:
        g = models.FilmGuide(status="none", stage="research", storyboard_enabled=False)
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
        storyboard_enabled=bool(g.storyboard_enabled), reports=[schemas.FilmFeedbackOut.model_validate(r) for r in reports],
        runs=runs or 0, cost_usd=cost,
    )


def _admin_detail(db: Session, ext: models.ExternalFilm, film: Optional[dict]) -> schemas.AdminFilmDetail:
    if film is None and tmdb.is_available():
        try:
            film = tmdb.details(ext.tmdb_id)
        except tmdb.TmdbError:
            film = None
    g = _guide_of(db, ext)
    # The AI-started guide as rows, so the editor can offer "Start from it" (the admin sees a guide
    # that is still waiting for review, too).
    ai_rows = film_pipeline.guide_rows(g.guide) if g is not None and g.status in ("published", "awaiting_review") else []
    return schemas.AdminFilmDetail(
        id=ext.id,
        tmdb_id=ext.tmdb_id,
        film=_detail_out(film, ext, None, reveal=True) if film else None,
        handling=ext.handling,
        care_note=ext.care_note,
        logline=ext.logline,
        ai_status=_ai_status(g),
        lgn=[_admin_prompt(r) for r in _sorted(_rows(db, ext.id, "lgn"))],
        ai=[schemas.AdminPrompt(source="ai", external_film_id=ext.id, **r) for r in ai_rows],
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
    if "handling" in data and data["handling"] is not None:
        ext.handling = data["handling"]
    if "care_note" in data:
        ext.care_note = _clean(data["care_note"])
    if "logline" in data:
        ext.logline = _clean(data["logline"])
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
    LGN's notes, restore and edits to *other* things stay. A guide LGN has edited by hand is
    never thrown away."""
    ext = _admin_ext(db, tmdb_id)
    g = _guide_of(db, ext)
    if g is not None:
        if g.guide_edited_at:
            raise HTTPException(status.HTTP_409_CONFLICT, "LGN has edited this guide by hand. Generation never overwrites an edit.")
        g.status, g.stage, g.failures, g.lease_until, g.run_id = "none", "research", 0, None, None
        g.brief = g.guide = g.review = g.tags = g.prompt_versions = g.held_reason = None
        db.commit()
    return _admin_detail(db, ext, None)


# --- LGN's own questions ---


def _check_prompt(kind: str, content: Optional[str], steps: Optional[str]) -> None:
    if kind == "reflect" and not (content or "").strip():
        raise HTTPException(422, "A Reflect question needs its question text.")
    if kind == "practice" and not (steps or "").strip():
        raise HTTPException(422, "A Practice action needs at least one step.")


def _default_title(kind: str, dimension: str) -> str:
    return f"{dimension.capitalize()} {'question' if kind == 'reflect' else 'practice'}"


def _replace_set(db: Session, ext_id: Optional[int], source: str, kind: str,
                 items: List[schemas.AdminPromptItem]) -> List[schemas.AdminPrompt]:
    """Make `items` the WHOLE set for one kind: what the editor sends is what is
    kept, and anything not sent is removed (a cleared slot is a deleted question).
    All or nothing: it is checked first, then swapped in one transaction."""
    seen = set()
    for item in items:
        _check_prompt(kind, item.content, item.steps)
        if item.dimension in seen:
            raise HTTPException(422, f"Only one {kind} item per circle: {item.dimension} appears twice.")
        seen.add(item.dimension)
    for old in [r for r in _rows(db, ext_id, source) if r.kind == kind]:
        db.delete(old)
    reflect = kind == "reflect"
    rows = [
        models.FilmPrompt(
            external_film_id=ext_id, source=source, kind=kind, dimension=item.dimension, position=1,
            title=_clean(item.title) or _default_title(kind, item.dimension),
            content=_clean(item.content) if reflect else None,
            steps=None if reflect else _clean(item.steps),
            tips=None if reflect else _clean(item.tips),
        )
        for item in items
    ]
    db.add_all(rows)
    db.commit()
    for row in rows:
        db.refresh(row)
    return [_admin_prompt(r) for r in _sorted(rows)]


@router.put("/api/admin/films/{tmdb_id}/prompts/{kind}", response_model=List[schemas.AdminPrompt])
def admin_replace_lgn_set(tmdb_id: int, kind: schemas.PromptKind, body: schemas.AdminPromptSet,
                          db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    """Save LGN's whole Reflect or Practice set for a film in one go (the editor's
    Save). An empty list removes it, so the film goes back to the universal set."""
    return _replace_set(db, _admin_ext(db, tmdb_id).id, "lgn", kind, body.items)


@router.post("/api/admin/film-prompts", response_model=schemas.AdminPrompt, status_code=status.HTTP_201_CREATED)
def admin_create_prompt(body: schemas.AdminPromptCreate, db: Session = Depends(get_db),
                        _: bool = Depends(require_admin)):
    _check_prompt(body.kind, body.content, body.steps)
    if body.tmdb_id is None:  # Universal is the site-wide guide now (Site pages > Universal guide)
        raise HTTPException(422, "Say which film this is for. Universal is edited under Site pages > Universal guide.")
    ext_id, source = _admin_ext(db, body.tmdb_id).id, "lgn"
    peers = [r for r in _rows(db, ext_id, source) if r.kind == body.kind and r.dimension == body.dimension]
    row = models.FilmPrompt(
        external_film_id=ext_id, source=source, kind=body.kind, dimension=body.dimension,
        position=max([r.position for r in peers], default=0) + 1,
        title=_clean(body.title) or _default_title(body.kind, body.dimension),
        content=_clean(body.content), steps=_clean(body.steps), tips=_clean(body.tips),
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return _admin_prompt(row)


@router.patch("/api/admin/film-prompts/{prompt_id}", response_model=schemas.AdminPrompt)
def admin_update_prompt(prompt_id: int, body: schemas.AdminPromptUpdate, db: Session = Depends(get_db),
                        _: bool = Depends(require_admin)):
    row = db.query(models.FilmPrompt).filter(models.FilmPrompt.id == prompt_id).first()
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Prompt not found.")
    for key, value in body.model_dump(exclude_unset=True).items():
        if key in ("dimension", "position") and value is None:
            continue
        setattr(row, key, value if key in ("dimension", "position") else _clean(value))
    _check_prompt(row.kind, row.content, row.steps)
    db.commit()
    db.refresh(row)
    return _admin_prompt(row)


@router.delete("/api/admin/film-prompts/{prompt_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_prompt(prompt_id: int, db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    row = db.query(models.FilmPrompt).filter(models.FilmPrompt.id == prompt_id).first()
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Prompt not found.")
    db.delete(row)
    db.commit()


# --- inbox ---


@router.get("/api/admin/film-feedback", response_model=List[schemas.FilmFeedbackOut])
def admin_list_feedback(status_filter: Optional[str] = None, types: Optional[str] = None,
                        db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    """The film inbox. `types` (comma separated) narrows it: the admin's Inbox asks for the notes that
    aren't reports, because a report ("Report this page") lives in the review queue instead."""
    q = db.query(models.FilmFeedback)
    if status_filter in ("new", "reviewed", "resolved"):
        q = q.filter(models.FilmFeedback.status == status_filter)
    wanted = [t for t in (types or "").split(",") if t in ("suggestion", "something_off", "not_found")]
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

QUEUE_DEFAULT = ("held", "awaiting_review")


def _guide_or_404(db: Session, tmdb_id: int) -> tuple:
    ext = _admin_ext(db, tmdb_id)
    g = _guide_of(db, ext)
    if g is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "This film has no guide yet.")
    return ext, g


@router.get("/api/admin/film-review", response_model=List[schemas.AdminReviewItem])
def admin_review_queue(status_filter: Optional[str] = None, tag: Optional[str] = None,
                       db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    """What needs a person: held films, guides waiting for review, and films with an open report,
    reports first. `status_filter`: "reported", "all", or one status (published, excluded...) to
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
        return n > 0 or status_ in QUEUE_DEFAULT

    order = {"held": 0, "awaiting_review": 1}
    kept = [(g, ext, n) for g, ext, n in rows if wanted(g, n) and (not tag or tag in ((g.tags if g else None) or []))]
    kept.sort(key=lambda r: (-r[2], order.get(r[0].status if r[0] else "", 2), -(r[1].updated_at or datetime.min).timestamp()))
    with ThreadPoolExecutor(max_workers=8) as pool:
        titles = list(pool.map(_live_title, [ext.tmdb_id for _g, ext, _n in kept])) if tmdb.is_available() else [(None, None)] * len(kept)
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


REVIEW_ACTIONS = ("approve", "confirm", "clear", "release", "keep-held", "restore", "run")


@router.post("/api/admin/film-review/{tmdb_id}/{action}", response_model=schemas.AdminGuide)
async def admin_review_action(tmdb_id: int, action: str, body: Optional[schemas.AdminReviewAction] = None,
                              db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    """What LGN decides in the review queue: approve a guide that is waiting; confirm a harmful film;
    clear a false flag; release or keep held a production-harm film; restore an excluded film; or run
    the pipeline now. Clear, release and restore send the film back through the pipeline, from its
    saved brief, and run it here, so the result is on screen."""
    if action not in REVIEW_ACTIONS:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Unknown action.")
    ext, g = _guide_or_404(db, tmdb_id)
    try:
        if action == "approve":
            film_pipeline.approve(db, g)
        elif action == "confirm":
            title, _year = await run_in_threadpool(_live_title, tmdb_id)
            film_pipeline.confirm_harmful(db, g, title or "This film")
        elif action == "keep-held":
            film_pipeline.keep_held(db, g)
        elif action == "clear":
            film_pipeline.clear_flag(db, g)
        elif action == "release":
            film_pipeline.release(db, g)
        elif action == "restore":
            film_pipeline.restore(db, g, (body.rating if body else None) or "LGN")
        elif g.status not in ("none", "failed", "generating"):
            raise ValueError(f"A film that is {g.status.replace('_', ' ')} has nothing to run. Start it over first.")
    except ValueError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, str(exc))
    if action in ("clear", "release", "restore", "run"):
        llm = film_llm.get_llm()
        if llm is None:
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "No model is set up on this server (see ANTHROPIC_API_KEY).")
        film = await run_in_threadpool(_tmdb_details, tmdb_id)
        # Taking the lease may have to wait for an earlier job's to lapse: an admin asking again is fine.
        g.lease_until = None
        db.commit()
        await film_pipeline.start_or_resume(db, ext, film, llm=llm, trigger=action if action in ("clear", "release", "restore") else "admin")
    return _admin_guide(db, ext)


@router.patch("/api/admin/film-review/{tmdb_id}/guide", response_model=schemas.AdminGuide)
def admin_edit_guide(tmdb_id: int, body: schemas.AdminGuideEdit, db: Session = Depends(get_db),
                     _: bool = Depends(require_admin)):
    """LGN edits by hand: the guide's text (which generation will then never overwrite), or its
    own fields: the Watch page note, the stand-taking note and the Storyboard switch."""
    ext, g = _guide_or_404(db, tmdb_id)
    text: dict = {}
    if body.circles:
        try:
            text["circles"] = {k: schemas.AdminGuideCircleEdit.model_validate(v).model_dump(exclude_unset=True)
                               for k, v in body.circles.items()}
        except Exception as exc:  # noqa: BLE001 -- a malformed circle is the editor's mistake
            raise HTTPException(422, f"That edit isn't in the right shape: {exc}")
    for key in ("content_note", "show_content_note", "elevate_support"):
        if getattr(body, key) is not None:
            text[key] = getattr(body, key)
    if text:
        try:
            film_pipeline.edit_guide(db, g, text)
        except ValueError as exc:
            raise HTTPException(status.HTTP_409_CONFLICT, str(exc))
    fields = body.model_dump(exclude_unset=True)
    if "watch_note" in fields:
        g.watch_note = _clean(fields["watch_note"])
    if "stand_taking_note" in fields:
        g.stand_taking_note = _clean(fields["stand_taking_note"])
    if fields.get("storyboard_enabled") is not None:
        g.storyboard_enabled = bool(fields["storyboard_enabled"])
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

    return {"today": totals(midnight), "last_7_days": totals(now - timedelta(days=7)), "all_time": totals(None),
            "daily_cap": settings.FILM_AI_DAILY_CAP, "started_today": film_pipeline.runs_today(db, now)}


# ------------------------------------------------------------------ flag


@router.get("/api/features", response_model=schemas.PublicFeatures)
def public_features(response: Response, db: Session = Depends(get_db)):
    """What the site should show. Never cached: a switch must take effect now."""
    response.headers["Cache-Control"] = NO_CACHE
    return schemas.PublicFeatures(beyond_the_screen=features.beyond_enabled(db))


def _feature_state(db: Session) -> schemas.FeatureState:
    return schemas.FeatureState(
        enabled=features.beyond_enabled(db),
        source=features.beyond_source(db),
        default=features.beyond_default(),
    )


@router.get("/api/admin/features/beyond-the-screen", response_model=schemas.FeatureState)
def admin_get_feature(db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    return _feature_state(db)


@router.put("/api/admin/features/beyond-the-screen", response_model=schemas.FeatureState)
def admin_set_feature(body: schemas.FeatureUpdate, db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    features.set_beyond(db, body.enabled)
    return _feature_state(db)


router.include_router(public)
