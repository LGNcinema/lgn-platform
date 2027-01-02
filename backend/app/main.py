import base64
import binascii
import json
import os
import re
import secrets
from collections import Counter
from datetime import timedelta
from contextlib import asynccontextmanager
from fastapi import FastAPI, Depends, HTTPException, Query, status, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response, StreamingResponse
from sqlalchemy import and_, func, or_
from sqlalchemy.orm import Session, defer
from datetime import datetime
from typing import List, Optional

import anthropic

from app.database import engine, Base, SessionLocal, get_db
from app.config import settings
from app import edge_cache, features, geme, givebutter, login_limit, models, notify, schemas, site_gate
from app.edge_cache import PUBLIC_CONTENT_CACHE
from app.films_api import router as films_router
from app.auth import create_token, require_admin, require_configured, verify_password
from app.video import fetch_vimeo_metadata, parse_video_source

# True on Vercel, at build time and at runtime alike -- Vercel sets VERCEL=1 in
# both. Used only to keep local-development bootstrapping out of a deployment.
IS_SERVERLESS = bool(os.getenv("VERCEL"))

EMAIL_PATTERN = r"[^@\s]+@[^@\s]+\.[^@\s]+"


def _should_bootstrap_database() -> bool:
    """Whether this process should create and seed tables on startup.

    Local development only. Two reasons it must not run on a deployment:

    1. The SQL migrations own the deployed schema (`backend/migrations`,
       applied with `backend/migrate.py`). `create_all` would race those -- it creates
       whatever the *models* currently say and silently skips tables that
       already exist, so a half-migrated database would be papered over rather
       than reported.
    2. This ran once per process. A serverless function starts a new process
       per cold start, so it would become a schema check and a `SELECT count(*)`
       against production on every one of them.

    Requires ENV=development explicitly, rather than trusting `!= production`,
    so a deployment that forgets to set ENV at all still fails safe.

    DB_BOOTSTRAP turns it off for the other local workflow: driving the schema
    from the SQL migrations with `migrate.py up`, the same files that run
    against the deployed database. Leaving both on does not work -- see
    DB_BOOTSTRAP in app/config.py.
    """
    return settings.ENV == "development" and settings.DB_BOOTSTRAP and not IS_SERVERLESS


def _bootstrap_database():
    """Create the tables and seed one sample capsule if the database is empty."""
    models.Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        if db.query(models.Capsule).count() == 0:
            sample_capsule = models.Capsule(
                month="2026-07",
                title="Lightpoles",
                description="A community platform that offers one short film each month as common ground for reflection, discussion, and practice.",
                is_active=True,
                pre_watch_prompt="Who comes to mind when you hear the phrase “a light in the darkness”? What did they do that made them a light?",
                pre_watch_supporting_text="You don’t need to write anything down. Simply carry the question with you as you watch."
            )
            db.add(sample_capsule)
            db.commit()
            db.refresh(sample_capsule)

            # Mirrors backend/seed.sql so local SQLite dev exercises the same
            # Vimeo embed path as a real capsule, rather than a progressive mp4.
            # Poster and runtime come from Vimeo itself rather than a stock
            # image, so local dev shows a real frame of the film. Best-effort:
            # offline, these stay NULL and the player draws its own fallback.
            meta = fetch_vimeo_metadata("1052574030", "53c90178cb")

            sample_film = models.Film(
                capsule_id=sample_capsule.id,
                title="For the Love of God!",
                director="TBD",
                duration="10 min",
                video_provider="vimeo",
                video_id="1052574030",
                video_hash="53c90178cb",
                video_aspect_ratio="16 / 9",
                video_duration_seconds=meta.get("duration_seconds"),
                thumbnail_url=meta.get("thumbnail_url"),
                description="A short film exploring purpose and light in the darkness.",
                theme="Purpose"
            )
            db.add(sample_film)
            db.commit()
    except Exception as e:
        print(f"Database startup/seed error: {e}")
    finally:
        db.close()


@asynccontextmanager
async def lifespan(app: FastAPI):
    if _should_bootstrap_database():
        _bootstrap_database()
    yield

app = FastAPI(
    title="LGN Platform API",
    description="API for the cinema production platform and monthly capsules.",
    version="1.0.0",
    lifespan=lifespan
)

@app.middleware("http")
async def edge_cache_middleware(request: Request, call_next):
    """Tag what Vercel's edge may keep, and clear it when an admin changes
    something (app/edge_cache.py). Waited on: Vercel may stop the function
    once it answers, and "Saved" should mean the site is up to date."""
    response = await call_next(request)
    if edge_cache.is_content(response.headers.get("Cache-Control")):
        response.headers["Vercel-Cache-Tag"] = edge_cache.CONTENT_TAG
    elif response.status_code < 300 and edge_cache.changes_content(request.method, request.url.path):
        await run_in_threadpool(edge_cache.clear)
    return response


# ---------------------------------------------------------------------------
# Pre-launch gate (app/site_gate.py): until the public launch, every /api
# request needs the site pass except the gate's own endpoint and the admin's.
# Declared before CORS so CORS wraps it and its refusals carry CORS headers.
# ---------------------------------------------------------------------------

@app.middleware("http")
async def site_gate_middleware(request: Request, call_next):
    if not site_gate.is_active() or not site_gate.needs_pass(request.url.path, request.method) or request.method == "OPTIONS":
        return await call_next(request)
    if not site_gate.verify_cookie(request.cookies.get(site_gate.COOKIE_NAME)):
        return JSONResponse(status_code=status.HTTP_401_UNAUTHORIZED, content={"detail": "site_locked"})
    response = await call_next(request)
    # Keep the CDN from caching a gated response and serving it to anyone.
    # The visitor's own browser may still keep it for its usual max-age
    # (photos: an hour), so pictures aren't fetched again on every view.
    cache = response.headers.get("Cache-Control", "")
    if "public" in cache or "s-maxage" in cache:
        browser = re.search(r"(?<![-\w])max-age=(\d+)", cache)
        response.headers["Cache-Control"] = f"private, max-age={browser.group(1)}" if browser else "private, no-store"
    return response


def _set_site_pass(request: Request, response: Response) -> None:
    if not site_gate.is_active():
        return
    response.set_cookie(
        site_gate.COOKIE_NAME,
        site_gate.create_cookie(),
        max_age=site_gate.cookie_max_age(),
        httponly=True,
        secure=request.url.scheme == "https" or request.headers.get("x-forwarded-proto") == "https",
        samesite="lax",
        path="/",
    )


@app.get("/api/site-access", response_model=schemas.SiteAccessStatus)
def site_access_status(request: Request):
    """Whether this visitor still has to enter the site password."""
    locked = site_gate.is_active() and not site_gate.verify_cookie(request.cookies.get(site_gate.COOKIE_NAME))
    return schemas.SiteAccessStatus(locked=locked, public_launch=site_gate.PUBLIC_LAUNCH)


@app.post("/api/site-access", response_model=schemas.SiteAccessStatus)
def site_access_unlock(payload: schemas.SiteAccessRequest, request: Request, response: Response):
    """Exchange the site password for the site pass (an HttpOnly cookie)."""
    if site_gate.is_active():
        if not site_gate.verify_password(payload.password):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid password")
        _set_site_pass(request, response)
    return schemas.SiteAccessStatus(locked=False, public_launch=site_gate.PUBLIC_LAUNCH)


# Configure CORS
origins = [origin.strip() for origin in settings.CORS_ORIGINS.split(",") if origin.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins if "*" not in origins else ["*"],
    allow_credentials=True if "*" not in origins else False,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(films_router)

@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content={"detail": f"Internal Server Error: {str(exc)}"},
        headers={"Access-Control-Allow-Origin": "*"}
    )

# ---------------------------------------------------------------------------
# Shared helpers
# ---------------------------------------------------------------------------

def _stories_cache(db: Session) -> str:
    """Cache-Control for what depends on which stories are published. Set it
    before reading the stories: a release landing in between then only means
    a shorter-lived copy, never an old one kept past it."""
    Capsule, now = models.Capsule, datetime.utcnow()
    release = (
        db.query(func.min(Capsule.publish_at))
        .filter(Capsule.is_active.isnot(True), Capsule.publish_at > now)
        .scalar()
    )
    return edge_cache.until(release, now)


def _published_filter():
    """SQL condition selecting the capsules the public may see.

        published == is_active OR (publish_at IS NOT NULL AND publish_at <= utcnow())

    The rule itself lives in exactly one place -- `Capsule.is_published` in
    app/models.py, a hybrid property whose Python and SQL forms are written
    together. This helper and `_is_published` below are the two named doors
    onto it, so no endpoint ever spells the comparison out again.

    Evaluated at read time, which is why scheduled publishing needs no cron job
    and no background worker: the moment `publish_at` slips into the past, the
    next request already sees the capsule.
    """
    return models.Capsule.is_published


def _is_published(capsule: models.Capsule) -> bool:
    """The same rule as `_published_filter`, applied to one loaded capsule."""
    return bool(capsule.is_published)


def _capsule_not_found(capsule_id: int) -> HTTPException:
    """404 for a capsule the caller may not see.

    Deliberately identical to the 404 for an id that does not exist at all: a
    public request for an unpublished capsule must not be able to tell a hidden
    draft from a typo. A capsule detail carries the film's video_id and
    video_hash, so confirming that id 7 exists but is embargoed would be enough
    to make an unreleased film findable.
    """
    return HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail=f"Capsule with id {capsule_id} not found.",
    )


def _capsule_detail(capsule: models.Capsule, *, public: bool = False) -> schemas.CapsuleDetail:
    """Assemble a CapsuleDetail, tolerating a broken/absent relation.

    Each relation is loaded defensively so a single bad row (e.g. a column that
    a not-yet-applied migration has not added) degrades that one section rather
    than 500-ing the whole capsule page. A story whose own guide is off sends
    the public none of it: its page is on the Universal guide.
    """
    film = None
    reflections = []
    practices = []

    try:
        film = capsule.film
    except Exception as e:
        print(f"Error fetching film relation: {e}")

    try:
        reflections = [] if public and capsule.guide_off else capsule.reflections or []
    except Exception as e:
        print(f"Error fetching reflections relation: {e}")

    try:
        practices = [] if public and capsule.guide_off else capsule.practices or []
    except Exception as e:
        print(f"Error fetching practices relation: {e}")

    bts_photos, bts_hero, bts_logo, poster, still, teaser_image = [], None, None, None, None, None
    try:
        bts_photos, bts_hero, bts_logo = capsule.bts_photos, capsule.bts_hero, capsule.bts_logo
        poster, still, teaser_image = capsule.poster, capsule.still, capsule.teaser_image
    except Exception as e:
        print(f"Error fetching photos relation: {e}")

    return schemas.CapsuleDetail(
        id=capsule.id,
        month=capsule.month,
        title=capsule.title,
        description=capsule.description,
        is_active=capsule.is_active,
        publish_at=capsule.publish_at,
        is_published=_is_published(capsule),
        pre_watch_prompt=capsule.pre_watch_prompt,
        pre_watch_supporting_text=capsule.pre_watch_supporting_text,
        spark_url=capsule.spark_url,
        bts_copyright=capsule.bts_copyright,
        bts_credits=capsule.bts_credits,
        bts_filmmaker=capsule.bts_filmmaker,
        bts_intention=capsule.bts_intention,
        bts_process=capsule.bts_process,
        reflect_tier=capsule.reflect_tier,
        practice_tier=capsule.practice_tier,
        tmdb_id=capsule.tmdb_id,
        guide_off=capsule.guide_off,
        care_note_shown=capsule.care_note_shown,
        care_note=capsule.care_note,
        teaser_title=capsule.teaser_title,
        teaser_text=capsule.teaser_text,
        created_at=capsule.created_at,
        film=film,
        reflections=reflections,
        practices=practices,
        bts_photos=bts_photos,
        bts_hero=bts_hero,
        bts_logo=bts_logo,
        poster=poster,
        still=still,
        teaser_image=teaser_image,
    )


def _enrich_film_payload(payload: dict) -> dict:
    """Normalize and enrich a film payload in place, returning it.

    An admin may paste whatever the studio sent them (a raw <iframe> embed
    snippet, a player.vimeo.com URL, a vimeo.com/ID/HASH link, or an mp4). If
    no provider was supplied explicitly, derive the source fields from it.
    Explicitly-supplied values always win.

    Then pull the real poster frame and runtime from Vimeo once, at write time,
    so the player never has to look them up at render time. Best-effort: any
    failure just leaves the fields NULL and the player falls back gracefully.
    """
    if payload.get("video_url") and not payload.get("video_provider"):
        source = parse_video_source(payload["video_url"])
        if source.provider:
            payload["video_provider"] = source.provider
        if source.video_id and not payload.get("video_id"):
            payload["video_id"] = source.video_id
        if source.video_hash and not payload.get("video_hash"):
            payload["video_hash"] = source.video_hash

    if payload.get("video_provider") == "vimeo" and payload.get("video_id"):
        if not payload.get("thumbnail_url") or not payload.get("video_duration_seconds"):
            meta = fetch_vimeo_metadata(payload["video_id"], payload.get("video_hash"))
            if meta.get("thumbnail_url") and not payload.get("thumbnail_url"):
                payload["thumbnail_url"] = meta["thumbnail_url"]
            if meta.get("duration_seconds") and not payload.get("video_duration_seconds"):
                payload["video_duration_seconds"] = meta["duration_seconds"]

    return payload


def _get_or_404(db: Session, model, item_id: int, label: str):
    """Fetch a row by primary key or raise a 404 naming what was missing."""
    instance = db.query(model).filter(model.id == item_id).first()
    if not instance:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"{label} with id {item_id} not found.",
        )
    return instance


# Endpoints
@app.get("/api/health")
def health_check():
    return {"status": "healthy", "environment": settings.ENV}

@app.get("/api/capsules/active", response_model=schemas.CapsuleDetail)
def get_active_capsule(response: Response, db: Session = Depends(get_db)):
    """
    Retrieve the current monthly capsule: the PUBLISHED capsule with the
    greatest `month`.

    `month` is `YYYY-MM`, so lexical ordering is chronological. Many capsules
    may be published at once (together they are the public tab bar); this is
    simply the newest of them, so publishing an older month never steals the
    current slot from a newer one.

    Includes the monthly film, reflections, gatherings, and practices.

    404s when nothing is published. It deliberately does NOT fall back to the
    most recently created capsule as it once did -- that fallback would serve a
    draft or an embargoed capsule, film video ids and all, to anyone.
    """
    response.headers["Cache-Control"] = _stories_cache(db)
    try:
        capsule = (
            db.query(models.Capsule)
            .filter(_published_filter())
            .order_by(models.Capsule.month.desc())
            .first()
        )

        if not capsule:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="No active monthly capsule found."
            )

        return _capsule_detail(capsule, public=True)
    except HTTPException:
        raise
    except Exception as e:
        print(f"Error in get_active_capsule: {e}")
        import traceback
        traceback.print_exc()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Error fetching active capsule: {str(e)}"
        )

@app.get("/api/capsules/upcoming", response_model=Optional[schemas.UpcomingTeaser])
def upcoming_teaser(response: Response, db: Session = Depends(get_db)):
    """The home page's card for the next story, before it goes live: the
    soonest scheduled story's teaser (title, line and picture), or null when
    none is scheduled or it has no teaser yet. Cached at the edge
    (_stories_cache)."""
    response.headers["Cache-Control"] = _stories_cache(db)
    Capsule = models.Capsule
    capsule = (
        db.query(Capsule)
        .filter(Capsule.is_active.isnot(True), Capsule.publish_at > datetime.utcnow())
        .order_by(Capsule.publish_at)
        .first()
    )
    if capsule is None:
        return None
    image = capsule.teaser_image
    title, text = _clean(capsule.teaser_title), _clean(capsule.teaser_text)
    if not (title or text or image):
        return None
    return schemas.UpcomingTeaser(
        month=capsule.month, title=title, text=text,
        image_url=image["url"] if image else None, image_crop=image["crop"] if image else None,
    )


@app.get("/api/capsules", response_model=List[schemas.Capsule])
def list_capsules(response: Response, db: Session = Depends(get_db)):
    """
    List every PUBLISHED capsule, newest month first.

    This feeds the public site's capsule tab bar. Drafts and capsules whose
    `publish_at` has not arrived yet are omitted entirely -- use
    GET /api/admin/capsules to see those.
    """
    response.headers["Cache-Control"] = _stories_cache(db)
    return (
        db.query(models.Capsule)
        .filter(_published_filter())
        .order_by(models.Capsule.month.desc())
        .all()
    )

@app.get("/api/capsules/{capsule_id}", response_model=schemas.CapsuleDetail)
def get_capsule_detail(capsule_id: int, response: Response, db: Session = Depends(get_db)):
    """
    Get a specific PUBLISHED capsule with all its features.

    An unpublished capsule 404s with the same detail as a nonexistent id, so
    this endpoint cannot be used to confirm that a hidden draft exists.
    """
    response.headers["Cache-Control"] = _stories_cache(db)
    try:
        capsule = (
            db.query(models.Capsule)
            .filter(models.Capsule.id == capsule_id, _published_filter())
            .first()
        )
        if not capsule:
            raise _capsule_not_found(capsule_id)

        return _capsule_detail(capsule, public=True)
    except HTTPException:
        raise
    except Exception as e:
        print(f"Error in get_capsule_detail: {e}")
        import traceback
        traceback.print_exc()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Error fetching capsule detail: {str(e)}"
        )


@app.post("/api/capsules", response_model=schemas.Capsule, status_code=status.HTTP_201_CREATED)
def create_capsule(
    capsule: schemas.CapsuleCreate,
    db: Session = Depends(get_db),
    _: bool = Depends(require_admin),
):
    """
    Create a new capsule. Admin only.

    Accepts `is_active` (published now) and `publish_at` (scheduled go-live,
    naive UTC). Publishing this capsule does NOT unpublish any other -- many
    capsules are published at once by design.
    """
    db_capsule = db.query(models.Capsule).filter(models.Capsule.month == capsule.month).first()
    if db_capsule:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Capsule for month {capsule.month} already exists."
        )

    db_capsule = models.Capsule(**capsule.model_dump())
    db.add(db_capsule)
    db.commit()
    db.refresh(db_capsule)
    return db_capsule

@app.post("/api/capsules/{capsule_id}/film", response_model=schemas.Film, status_code=status.HTTP_201_CREATED)
def create_film_for_capsule(
    capsule_id: int,
    film: schemas.FilmCreate,
    db: Session = Depends(get_db),
    _: bool = Depends(require_admin),
):
    """
    Add a film to a specific capsule. Admin only.

    Use PUT /api/admin/capsules/{capsule_id}/film to upsert instead of erroring
    when the capsule already has a film.
    """
    capsule = db.query(models.Capsule).filter(models.Capsule.id == capsule_id).first()
    if not capsule:
        raise HTTPException(status_code=404, detail="Capsule not found")

    if capsule.film:
        raise HTTPException(status_code=400, detail="Capsule already has a film associated with it")

    payload = _enrich_film_payload(film.model_dump())

    db_film = models.Film(**payload, capsule_id=capsule_id)
    db.add(db_film)
    db.commit()
    db.refresh(db_film)
    return db_film

@app.post("/api/capsules/{capsule_id}/reflections", response_model=schemas.Reflection, status_code=status.HTTP_201_CREATED)
def add_reflection(
    capsule_id: int,
    reflection: schemas.ReflectionCreate,
    db: Session = Depends(get_db),
    _: bool = Depends(require_admin),
):
    """
    Add a reflection to a specific capsule. Admin only.
    """
    capsule = db.query(models.Capsule).filter(models.Capsule.id == capsule_id).first()
    if not capsule:
        raise HTTPException(status_code=404, detail="Capsule not found")
        
    db_reflection = models.Reflection(**reflection.model_dump(), capsule_id=capsule_id)
    db.add(db_reflection)
    db.commit()
    db.refresh(db_reflection)
    return db_reflection

@app.post("/api/capsules/{capsule_id}/practices", response_model=schemas.Practice, status_code=status.HTTP_201_CREATED)
def add_practice(
    capsule_id: int,
    practice: schemas.PracticeCreate,
    db: Session = Depends(get_db),
    _: bool = Depends(require_admin),
):
    """
    Add a practice to a specific capsule. Admin only.
    """
    capsule = db.query(models.Capsule).filter(models.Capsule.id == capsule_id).first()
    if not capsule:
        raise HTTPException(status_code=404, detail="Capsule not found")
        
    db_practice = models.Practice(**practice.model_dump(), capsule_id=capsule_id)
    db.add(db_practice)
    db.commit()
    db.refresh(db_practice)
    return db_practice

def _decode_photo(data: Optional[str]) -> Optional[bytes]:
    """A submitted photo, as bytes -- or None when there isn't one.

    The browser sends a small JPEG as a data URL. Accept only real JPEG/PNG/WebP
    bytes (checked by signature, not by the label the client claims), so this
    public endpoint can't be used to park arbitrary files in the database.
    """
    if not data:
        return None
    payload = data.split(",", 1)[1] if data.startswith("data:") else data
    try:
        raw = base64.b64decode(payload, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(status_code=422, detail="The photo could not be read.")
    is_jpeg = raw[:3] == b"\xff\xd8\xff"
    is_png = raw[:8] == b"\x89PNG\r\n\x1a\n"
    is_webp = raw[:4] == b"RIFF" and raw[8:12] == b"WEBP"
    if not (is_jpeg or is_png or is_webp):
        raise HTTPException(status_code=422, detail="The photo must be a JPEG, PNG or WebP image.")
    return raw


def _photo_media_type(raw: bytes) -> str:
    if raw[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if raw[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    return "image/webp"


def _clean(value: Optional[str]) -> Optional[str]:
    value = (value or "").strip()
    return value or None


def _tagged_films(row: models.StoryboardSubmission) -> List[schemas.TaggedFilm]:
    """A story's extra film tags (stored as JSON). Bad data reads as none."""
    try:
        return [schemas.TaggedFilm(**f) for f in json.loads(row.extra_films or "[]")]
    except (ValueError, TypeError):
        return []


@app.post("/api/submissions/storyboard", response_model=schemas.StoryboardSubmitted, status_code=status.HTTP_201_CREATED)
def submit_storyboard(submission: schemas.StoryboardSubmissionCreate, db: Session = Depends(get_db)):
    """Add a story to the storyboard: about one of LGN's films (a published
    one -- a draft is 404, exactly like the capsule GETs, so this cannot be
    used to probe for hidden capsules) or about any other film, by title.

    Every submission lands pending: nobody else sees it until an admin approves
    it. The response carries a one-time `token` the author's browser keeps, to
    check on this submission later.
    """
    # The story's film: a published LGN film, or any other film by title (and its TMDB id, when it was
    # found with the film search). A TMDB film that is one of LGN's stories is that story.
    capsule = None
    film_title = film_year = tmdb_id = None
    if submission.capsule_id is None and submission.tmdb_id is not None:
        linked = db.query(models.Capsule.id).filter(
            models.Capsule.tmdb_id == submission.tmdb_id, _published_filter()
        ).first()
        if linked:
            submission.capsule_id = linked[0]
        else:
            tmdb_id = submission.tmdb_id
    if submission.capsule_id is not None:
        capsule = (
            db.query(models.Capsule)
            .filter(models.Capsule.id == submission.capsule_id, _published_filter())
            .first()
        )
        if not capsule:
            raise _capsule_not_found(submission.capsule_id)
    else:
        film_title = _clean(submission.film_title)
        film_year = _clean(submission.film_year)
        if not film_title:
            raise HTTPException(status_code=422, detail="Tag the film this story is about.")
    own_id = capsule.id if capsule else None

    name = _clean(submission.author_name)
    last_name = _clean(submission.author_last_name)
    email = _clean(submission.author_email)
    if not email:
        raise HTTPException(status_code=422, detail="Add your email, so we can ask about edits.")
    if not re.fullmatch(EMAIL_PATTERN, email):
        raise HTTPException(status_code=422, detail="That email address doesn't look right.")
    if not (name and last_name):
        raise HTTPException(status_code=422, detail="Add your first and last name.")
    # Extra tags: LGN films must be published ones (else kept as typed titles).
    published_ids = {
        cid for (cid,) in db.query(models.Capsule.id).filter(_published_filter()).all()
    }
    extra_films = [
        {
            "title": f.title.strip(),
            "year": _clean(f.year),
            "capsule_id": f.capsule_id if f.capsule_id in published_ids and f.capsule_id != own_id else None,
        }
        for f in submission.extra_films
        if own_id is None or f.capsule_id != own_id
    ]
    db_submission = models.StoryboardSubmission(
        capsule_id=own_id,
        film_title=film_title,
        film_year=film_year,
        tmdb_id=tmdb_id,
        content=submission.content.strip(),
        engagement=submission.engagement,
        dimension=submission.dimension,
        extra_films=json.dumps(extra_films) if extra_films else None,
        author_name=name,
        author_last_name=last_name,
        author_location=_clean(submission.author_location),
        author_email=email,
        is_anonymous=submission.anonymous,
        consent_to_share=True,
        photo=_decode_photo(submission.photo),
        owner_token=secrets.token_urlsafe(24),
    )
    db.add(db_submission)
    db.commit()
    db.refresh(db_submission)
    # The monthly email: Givebutter's contacts. Waited on (Vercel may stop
    # the function once it answers) but bounded, and a failure there
    # doesn't undo the story.
    if submission.monthly_email:
        givebutter.subscribe(email, name, last_name, givebutter.STORYBOARD_TAG)
    return schemas.StoryboardSubmitted(
        id=db_submission.id,
        token=db_submission.owner_token,
        status=db_submission.review_status,
        created_at=db_submission.created_at,
    )


@app.post("/api/submissions/newsletter", status_code=status.HTTP_204_NO_CONTENT)
def submit_newsletter(signup: schemas.NewsletterSignup):
    """The footer's newsletter form: straight to Givebutter's contacts, nothing
    kept here. It says so when Givebutter didn't take it, so nobody thinks
    they signed up when they didn't."""
    first, last, email = _clean(signup.first_name), _clean(signup.last_name), _clean(signup.email)
    if not (first and last):
        raise HTTPException(status_code=422, detail="Add your first and last name.")
    if not email or not re.fullmatch(EMAIL_PATTERN, email):
        raise HTTPException(status_code=422, detail="That email address doesn't look right.")
    if not givebutter.subscribe(email, first, last, givebutter.NEWSLETTER_TAG):
        raise HTTPException(status_code=502, detail="We couldn't sign you up just now. Please try again later.")


@app.get("/api/submissions/storyboard/{item_id}", response_model=schemas.StoryboardOwnStatus)
def storyboard_own_status(item_id: int, token: str, db: Session = Depends(get_db)):
    """Whether the author's own submission has been approved yet.

    Requires the submission's token; a wrong token is a plain 404, so this
    can't be used to learn anything about other people's submissions.
    """
    item = (
        db.query(models.StoryboardSubmission)
        .options(defer(models.StoryboardSubmission.photo))
        .filter(models.StoryboardSubmission.id == item_id)
        .first()
    )
    if not item or not item.owner_token or not secrets.compare_digest(item.owner_token, token):
        raise HTTPException(status_code=404, detail="Submission not found.")
    return schemas.StoryboardOwnStatus(id=item.id, status=item.review_status)


def _public_story_filter():
    return (
        models.StoryboardSubmission.consent_to_share.is_(True),
        models.StoryboardSubmission.is_approved.is_(True),
        models.StoryboardSubmission.content.isnot(None),
    )


@app.get("/api/capsules/{capsule_id}/storyboard", response_model=schemas.StoryboardResponse)
def get_storyboard(capsule_id: int, response: Response, db: Session = Depends(get_db)):
    """A campfire's public storyboard: approved stories whose authors agreed
    to share them, oldest first. Unpublished campfires 404.

    Photos are not inlined -- each story with one carries a `photo_url`, so
    this list stays a few KB however many photos there are.
    """
    response.headers["Cache-Control"] = _stories_cache(db)
    capsule = (
        db.query(models.Capsule)
        .filter(models.Capsule.id == capsule_id, _published_filter())
        .first()
    )
    if not capsule:
        raise _capsule_not_found(capsule_id)

    Sub = models.StoryboardSubmission
    rows = (
        db.query(Sub, Sub.photo.isnot(None).label("has_photo"))
        .options(defer(Sub.photo))
        .filter(Sub.capsule_id == capsule.id, *_public_story_filter())
        .order_by(Sub.created_at.asc(), Sub.id.asc())
        .all()
    )
    stories = [_public_story(row, has_photo) for row, has_photo in rows]
    return schemas.StoryboardResponse(capsule_id=capsule.id, month=capsule.month, stories=stories)


def _public_story(row: models.StoryboardSubmission, has_photo: bool) -> schemas.StoryboardStory:
    return schemas.StoryboardStory(
        id=row.id,
        content=row.content,
        film_title=row.film_title,
        film_year=row.film_year,
        author_name=None if row.is_anonymous else row.author_name,
        author_location=None if row.is_anonymous else row.author_location,
        photo_url=f"/api/storyboard/photos/{row.id}" if has_photo else None,
        created_at=row.created_at,
        dimension=row.dimension,
        engagement=row.engagement,
        extra_films=_tagged_films(row),
    )


@app.get("/api/storyboard/films/{tmdb_id}", response_model=schemas.StoryboardOtherFilmsResponse)
def get_storyboard_film(tmdb_id: int, response: Response, db: Session = Depends(get_db)):
    """Approved stories about one Go Beyond film (by its TMDB id), oldest first: its page's Storyboard."""
    response.headers["Cache-Control"] = _stories_cache(db)
    Sub = models.StoryboardSubmission
    rows = (
        db.query(Sub, Sub.photo.isnot(None).label("has_photo"))
        .options(defer(Sub.photo))
        .filter(Sub.capsule_id.is_(None), Sub.tmdb_id == tmdb_id, *_public_story_filter())
        .order_by(Sub.created_at.asc(), Sub.id.asc())
        .all()
    )
    return schemas.StoryboardOtherFilmsResponse(stories=[_public_story(row, has_photo) for row, has_photo in rows])


@app.get("/api/storyboard/other-films", response_model=schemas.StoryboardOtherFilmsResponse)
def get_storyboard_other_films(response: Response, db: Session = Depends(get_db)):
    """Approved stories about films that aren't LGN's, oldest first (the
    page puts them on the board with every film's)."""
    response.headers["Cache-Control"] = _stories_cache(db)
    Sub = models.StoryboardSubmission
    rows = (
        db.query(Sub, Sub.photo.isnot(None).label("has_photo"))
        .options(defer(Sub.photo))
        .filter(Sub.capsule_id.is_(None), *_public_story_filter())
        .order_by(Sub.created_at.asc(), Sub.id.asc())
        .all()
    )
    return schemas.StoryboardOtherFilmsResponse(stories=[_public_story(row, has_photo) for row, has_photo in rows])


# Public photos are cached by Vercel's CDN (s-maxage) as well as by browsers
# (max-age). Without the CDN copy every view of a photo is read out of Neon,
# whose free plan suspends the database after 5 GB of transfer a month; with
# it, each photo leaves Neon about once a day per CDN region. Photo URLs are
# never reused (a replaced photo gets a new id), so a long CDN life is safe.
#
# Storyboard photos: an hour everywhere, so hiding a story takes its photo
# down within the hour.
STORYBOARD_PHOTO_CACHE = "public, max-age=3600, s-maxage=3600"
# Story photos (Behind the Film): a day at the CDN. Unpublishing a story
# leaves its photos reachable by URL for up to that long.
STORY_PHOTO_CACHE = "public, max-age=3600, s-maxage=86400"


@app.get("/api/storyboard/photos/{item_id}")
def storyboard_photo(item_id: int, db: Session = Depends(get_db)):
    """An approved story's photo. Anything not publicly visible is a 404, the
    same as a story with no photo. Cached for an hour (browser and CDN):
    short enough that un-approving a story takes its photo down the same
    day."""
    Sub = models.StoryboardSubmission
    row = (
        db.query(Sub.photo)
        .outerjoin(models.Capsule, models.Capsule.id == Sub.capsule_id)
        .filter(Sub.id == item_id, or_(Sub.capsule_id.is_(None), _published_filter()), *_public_story_filter())
        .first()
    )
    if not row or not row.photo:
        raise HTTPException(status_code=404, detail="Photo not found.")
    return Response(
        content=row.photo,
        media_type=_photo_media_type(row.photo),
        headers={"Cache-Control": STORYBOARD_PHOTO_CACHE},
    )


@app.get("/api/capsule-photos/{photo_id}")
def capsule_photo(photo_id: int, db: Session = Depends(get_db)):
    """A published story's photo. Drafts' photos are a 404, like the drafts
    themselves -- except a scheduled story's teaser picture, which the home
    page shows before it goes live."""
    Photo, Capsule = models.CapsulePhoto, models.Capsule
    row = (
        db.query(Photo.image)
        .join(Capsule, Capsule.id == Photo.capsule_id)
        .filter(
            Photo.id == photo_id,
            or_(_published_filter(), and_(Photo.kind == "teaser", Capsule.publish_at.isnot(None))),
        )
        .first()
    )
    if not row or not row.image:
        raise HTTPException(status_code=404, detail="Photo not found.")
    return Response(content=row.image, media_type=_photo_media_type(row.image), headers={"Cache-Control": STORY_PHOTO_CACHE})


# ===========================================================================
# Admin portal
#
# Everything below requires the shared admin password (see app/auth.py).
# `require_admin` answers 503 when no ADMIN_PASSWORD is configured and 401 for
# a missing, expired, or tampered token -- an unconfigured deploy fails closed.
#
# PATCH bodies are applied with `model_dump(exclude_unset=True)`: an omitted
# field is left untouched, while an explicit `null` clears a nullable column.
# ===========================================================================

# --- Auth ------------------------------------------------------------------

@app.post("/api/admin/login", response_model=schemas.AdminLoginResponse)
def admin_login(payload: schemas.AdminLoginRequest, request: Request, response: Response, db: Session = Depends(get_db)):
    """
    Exchange the shared admin password for a signed, expiring bearer token.

    The password is never logged or echoed back, and is compared in constant
    time. Five wrong ones from an address, and it waits (app/login_limit.py).
    """
    require_configured()
    login_limit.start(db, request)

    if not verify_password(payload.password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid password",
        )
    login_limit.clear(db, request)

    token, expires_at = create_token()
    # Staff get the site pass too, so the Preview tab's real page loads
    # while the pre-launch gate is up.
    _set_site_pass(request, response)
    return schemas.AdminLoginResponse(token=token, expires_at=expires_at)


@app.get("/api/admin/session", response_model=schemas.AdminSessionResponse)
def admin_session(request: Request, response: Response, _: bool = Depends(require_admin)):
    """
    Validate a stored token so the portal can restore a session after a reload
    (renewing the site pass, as the login does).
    """
    _set_site_pass(request, response)
    return schemas.AdminSessionResponse(valid=True)


# --- Capsules --------------------------------------------------------------

@app.get("/api/admin/capsules", response_model=List[schemas.Capsule])
def admin_list_capsules(
    db: Session = Depends(get_db),
    _: bool = Depends(require_admin),
):
    """
    Every capsule -- past, current, and upcoming -- newest month first.

    Unlike the public GET /api/capsules this deliberately includes drafts and
    capsules whose `publish_at` has not arrived yet: previewing unpublished
    content is the whole point of the editor. Each row still carries the
    derived `is_published`, so the portal can label a capsule
    draft / scheduled / published without doing its own clock arithmetic.
    """
    return db.query(models.Capsule).order_by(models.Capsule.month.desc()).all()


@app.get("/api/admin/capsules/{capsule_id}", response_model=schemas.CapsuleDetail)
def admin_get_capsule(
    capsule_id: int,
    db: Session = Depends(get_db),
    _: bool = Depends(require_admin),
):
    """
    A single capsule with its film, reflections, circles, and practices.

    Unfiltered by publication state -- this is how the editor previews a draft
    or a scheduled capsule before it goes live.
    """
    capsule = _get_or_404(db, models.Capsule, capsule_id, "Capsule")
    return _capsule_detail(capsule)


@app.post("/api/admin/capsules", response_model=schemas.Capsule, status_code=status.HTTP_201_CREATED)
def admin_create_capsule(
    capsule: schemas.CapsuleCreate,
    db: Session = Depends(get_db),
    _: bool = Depends(require_admin),
):
    """
    Create a capsule. Same rules as POST /api/capsules.
    """
    return create_capsule(capsule=capsule, db=db, _=True)


@app.patch("/api/admin/capsules/{capsule_id}", response_model=schemas.Capsule)
def admin_update_capsule(
    capsule_id: int,
    updates: schemas.CapsuleUpdate,
    db: Session = Depends(get_db),
    _: bool = Depends(require_admin),
):
    """
    Partially update a capsule. Omitted fields are left untouched.

    Accepts `is_active` (published now) and `publish_at` (scheduled go-live,
    naive UTC; send an explicit null to clear the schedule and return the
    capsule to draft). Publishing this capsule does NOT unpublish any other.
    """
    capsule = _get_or_404(db, models.Capsule, capsule_id, "Capsule")
    changes = updates.model_dump(exclude_unset=True)

    # `month` is unique -- reject a collision rather than letting the DB raise.
    new_month = changes.get("month")
    if new_month and new_month != capsule.month:
        clash = db.query(models.Capsule).filter(
            models.Capsule.month == new_month,
            models.Capsule.id != capsule_id,
        ).first()
        if clash:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Capsule for month {new_month} already exists.",
            )

    if changes.get("tmdb_id") is not None:
        taken = db.query(models.Capsule.id).filter(
            models.Capsule.tmdb_id == changes["tmdb_id"], models.Capsule.id != capsule_id
        ).first()
        if taken:
            raise HTTPException(status_code=400, detail="Another story is already that TMDB film.")
    if "care_note" in changes:
        changes["care_note"] = _clean(changes["care_note"])

    for field, value in changes.items():
        setattr(capsule, field, value)

    db.commit()
    db.refresh(capsule)
    return capsule


@app.delete("/api/admin/capsules/{capsule_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_capsule(
    capsule_id: int,
    db: Session = Depends(get_db),
    _: bool = Depends(require_admin),
):
    """
    Delete a capsule and everything hanging off it (cascade delete-orphan).
    """
    capsule = _get_or_404(db, models.Capsule, capsule_id, "Capsule")
    db.delete(capsule)
    db.commit()
    return None


# --- Film (1:1 with a capsule, so PUT upserts) ------------------------------

@app.put("/api/admin/capsules/{capsule_id}/film", response_model=schemas.Film)
def admin_upsert_film(
    capsule_id: int,
    film: schemas.FilmCreate,
    db: Session = Depends(get_db),
    _: bool = Depends(require_admin),
):
    """
    Create or replace the capsule's film.

    A capsule has at most one film, so the editor should never have to know
    whether it is creating or updating -- hence PUT rather than POST/PATCH.
    Runs the same embed parsing and Vimeo enrichment as POST
    /api/capsules/{id}/film.
    """
    capsule = _get_or_404(db, models.Capsule, capsule_id, "Capsule")
    payload = _enrich_film_payload(film.model_dump())

    db_film = capsule.film
    if db_film is None:
        db_film = models.Film(**payload, capsule_id=capsule_id)
        db.add(db_film)
    else:
        for field, value in payload.items():
            setattr(db_film, field, value)

    db.commit()
    db.refresh(db_film)
    return db_film


# --- Behind-the-scenes photos ----------------------------------------------

# The admin's browser shrinks a photo to ~1600px JPEG before upload; this caps
# what an upload may weigh once decoded.
MAX_CAPSULE_PHOTO_BYTES = 2_000_000
# The page's gallery is a 3 x 3 grid.
MAX_GALLERY_PHOTOS = 9


def _photo_out(photo: models.CapsulePhoto) -> schemas.CapsulePhoto:
    return schemas.CapsulePhoto(
        id=photo.id, url=f"/api/capsule-photos/{photo.id}", caption=photo.caption, position=photo.position,
        crop=schemas.PhotoCrop(x=photo.crop_x, y=photo.crop_y, zoom=photo.crop_zoom),
    )


@app.post(
    "/api/admin/capsules/{capsule_id}/photos",
    response_model=schemas.CapsulePhoto,
    status_code=status.HTTP_201_CREATED,
)
def admin_add_capsule_photo(
    capsule_id: int,
    payload: schemas.CapsulePhotoCreate,
    db: Session = Depends(get_db),
    _: bool = Depends(require_admin),
):
    """Add a gallery photo, or set one of the story's single pictures (large
    picture, logo, poster, teaser, video still), replacing the one before."""
    _get_or_404(db, models.Capsule, capsule_id, "Capsule")
    raw = _decode_photo(payload.image)
    if len(raw) > MAX_CAPSULE_PHOTO_BYTES:
        raise HTTPException(status_code=413, detail="That photo is too large. Please use a smaller one.")
    Photo = models.CapsulePhoto
    same_kind = db.query(Photo).filter(Photo.capsule_id == capsule_id, Photo.kind == payload.kind)
    if payload.kind == "bts":
        if same_kind.count() >= MAX_GALLERY_PHOTOS:
            raise HTTPException(status_code=409, detail=f"The gallery holds {MAX_GALLERY_PHOTOS} photos. Delete one first.")
    else:
        same_kind.delete(synchronize_session=False)
    last = (
        db.query(func.max(Photo.position))
        .filter(Photo.capsule_id == capsule_id, Photo.kind == payload.kind)
        .scalar()
    )
    photo = models.CapsulePhoto(
        capsule_id=capsule_id, kind=payload.kind, image=raw,
        caption=_clean(payload.caption), position=(last or 0) + 1,
    )
    db.add(photo)
    db.commit()
    db.refresh(photo)
    return _photo_out(photo)


@app.get("/api/admin/capsule-photos/{photo_id}")
def admin_capsule_photo(photo_id: int, db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    """Any story's photo, published or not -- the editor shows drafts too."""
    row = db.query(models.CapsulePhoto.image).filter(models.CapsulePhoto.id == photo_id).first()
    if not row or not row.image:
        raise HTTPException(status_code=404, detail="Photo not found.")
    return Response(content=row.image, media_type=_photo_media_type(row.image), headers={"Cache-Control": "private, no-store"})


@app.patch("/api/admin/capsule-photos/{photo_id}", response_model=schemas.CapsulePhoto)
def admin_update_capsule_photo(
    photo_id: int,
    updates: schemas.CapsulePhotoUpdate,
    db: Session = Depends(get_db),
    _: bool = Depends(require_admin),
):
    photo = _get_or_404(db, models.CapsulePhoto, photo_id, "Photo")
    changes = updates.model_dump(exclude_unset=True)
    if "caption" in changes:
        photo.caption = _clean(changes["caption"])
    if changes.get("position") is not None:
        photo.position = changes["position"]
    if updates.crop is not None:
        photo.crop_x, photo.crop_y, photo.crop_zoom = updates.crop.x, updates.crop.y, updates.crop.zoom
    db.commit()
    db.refresh(photo)
    return _photo_out(photo)


@app.delete("/api/admin/capsule-photos/{photo_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_capsule_photo(photo_id: int, db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    db.delete(_get_or_404(db, models.CapsulePhoto, photo_id, "Photo"))
    db.commit()
    return None


# --- For Filmmakers: claim requests -------------------------------------------

_EMAIL_RE = re.compile(EMAIL_PATTERN)


@app.post("/api/submissions/filmmaker-request", status_code=status.HTTP_201_CREATED)
def submit_filmmaker_request(request: schemas.FilmmakerRequestCreate, db: Session = Depends(get_db)):
    """A request from the For Filmmakers page. Directors, writers and producers
    send a link to their work on the film (required); cast and crew send what
    they'd like to share (required). Nothing is public: it waits for an admin."""
    if _clean(request.website):
        # The bot trap was filled in: look successful, store nothing.
        return {"ok": True}
    email = request.email.strip()
    if not _EMAIL_RE.fullmatch(email):
        raise HTTPException(status_code=422, detail="That email address doesn't look right.")
    link = _clean(request.work_link)
    message = _clean(request.message)
    if request.role == "cast-crew" and not message:
        raise HTTPException(status_code=422, detail="Tell us what you'd like to share.")
    if request.role != "cast-crew" and not link:
        raise HTTPException(status_code=422, detail="Add a link to your work on the film.")
    capsule_id = None
    if request.capsule_id is not None:
        published = db.query(models.Capsule.id).filter(
            models.Capsule.id == request.capsule_id, _published_filter()
        ).first()
        capsule_id = published[0] if published else None
    item = models.FilmmakerRequest(
        film_title=request.film_title.strip(),
        film_year=_clean(request.film_year),
        capsule_id=capsule_id,
        tmdb_id=None if capsule_id else request.tmdb_id,
        role=request.role,
        name=request.name.strip(),
        email=email,
        work_link=link,
        message=message,
    )
    db.add(item)
    db.commit()
    return {"ok": True}


def _about_film(query, model, capsule_id: Optional[int], tmdb_id: Optional[int]):
    """Narrow an inbox to one story or film (either id; a story linked to TMDB passes both)."""
    if capsule_id is None and tmdb_id is None:
        return query
    wanted = []
    if capsule_id is not None:
        wanted.append(model.capsule_id == capsule_id)
    if tmdb_id is not None:
        wanted.append(model.tmdb_id == tmdb_id)
    return query.filter(or_(*wanted))


@app.get("/api/admin/filmmaker-requests", response_model=List[schemas.FilmmakerRequest])
def admin_list_filmmaker_requests(capsule_id: Optional[int] = None, tmdb_id: Optional[int] = None,
                                  db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    query = _about_film(db.query(models.FilmmakerRequest), models.FilmmakerRequest, capsule_id, tmdb_id)
    return query.order_by(models.FilmmakerRequest.created_at.desc()).all()


@app.get("/api/admin/filmmaker-requests/waiting")
def admin_filmmaker_requests_waiting(db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    waiting = db.query(func.count(models.FilmmakerRequest.id)).filter(models.FilmmakerRequest.status == "new").scalar()
    return {"waiting": waiting or 0}


@app.patch("/api/admin/filmmaker-requests/{item_id}", response_model=schemas.FilmmakerRequest)
def admin_update_filmmaker_request(
    item_id: int,
    updates: schemas.FilmmakerRequestUpdate,
    db: Session = Depends(get_db),
    _: bool = Depends(require_admin),
):
    item = _get_or_404(db, models.FilmmakerRequest, item_id, "Request")
    for field, value in updates.model_dump(exclude_unset=True).items():
        setattr(item, field, value)
    db.commit()
    db.refresh(item)
    return item


@app.delete("/api/admin/filmmaker-requests/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_filmmaker_request(item_id: int, db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    db.delete(_get_or_404(db, models.FilmmakerRequest, item_id, "Request"))
    db.commit()
    return None


# --- "Improve this question" ------------------------------------------------

@app.post("/api/submissions/question-feedback", status_code=status.HTTP_201_CREATED)
def submit_question_feedback(feedback: schemas.QuestionFeedbackCreate, db: Session = Depends(get_db)):
    """Feedback on one Reflect or Practice question of a published story: one
    or more reasons, and/or a better question (with a name to credit). Nothing
    is public; it waits in the admin's Question feedback."""
    if _clean(feedback.website):
        # The bot trap was filled in: look successful, store nothing.
        return {"ok": True}
    suggestion = _clean(feedback.suggestion)
    if not feedback.reasons and not suggestion:
        noun = "practice" if feedback.section == "practice" else "question"
        raise HTTPException(status_code=422, detail=f"Choose what feels off, or suggest a better {noun}.")
    if feedback.tmdb_id is not None:
        # Any other film (Beyond the Screen): gone with the feature, like its pages.
        if not features.enabled(db, features.BEYOND):
            raise HTTPException(status_code=404, detail="Not found.")
        capsule_id, film_title = None, _clean(feedback.film_title)
    else:
        capsule = db.query(models.Capsule).filter(
            models.Capsule.id == feedback.capsule_id, _published_filter()
        ).first()
        if capsule is None:
            raise HTTPException(status_code=404, detail="That story isn't available.")
        capsule_id, film_title = capsule.id, capsule.title
    db.add(models.QuestionFeedback(
        capsule_id=capsule_id,
        tmdb_id=feedback.tmdb_id,
        film_title=film_title,
        section=feedback.section,
        dimension=feedback.dimension,
        version=feedback.version,
        question=feedback.question.strip(),
        reasons=",".join(dict.fromkeys(feedback.reasons)) or None,
        suggestion=suggestion,
        credit_name=_clean(feedback.credit_name),
    ))
    db.commit()
    notify.note(
        f"LGN Library: an idea to improve a {feedback.section} ({film_title or 'a film'})",
        f"Film: {film_title or 'unknown'}\nSection: {feedback.section}, {feedback.dimension}\n"
        f"The {feedback.section} as shown: {feedback.question.strip()}\n"
        f"What feels off: {', '.join(dict.fromkeys(feedback.reasons)) or '(nothing chosen)'}\n"
        f"A better one: {suggestion or '(none given)'}\n\n"
        "Nothing is public. Open the admin: Site pages > Feedback.",
    )
    return {"ok": True}


@app.get("/api/admin/question-feedback", response_model=List[schemas.QuestionFeedback])
def admin_list_question_feedback(capsule_id: Optional[int] = None, tmdb_id: Optional[int] = None,
                                 db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    query = _about_film(db.query(models.QuestionFeedback), models.QuestionFeedback, capsule_id, tmdb_id)
    return query.order_by(
        models.QuestionFeedback.created_at.desc(), models.QuestionFeedback.id.desc()
    ).all()


@app.get("/api/admin/question-feedback/waiting")
def admin_question_feedback_waiting(db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    questions = db.query(func.count(models.QuestionFeedback.id)).filter(models.QuestionFeedback.status == "new").scalar()
    sections = db.query(func.count(models.SectionFeedback.id)).filter(models.SectionFeedback.status == "new").scalar()
    return {"waiting": (questions or 0) + (sections or 0)}


@app.patch("/api/admin/question-feedback/{item_id}", response_model=schemas.QuestionFeedback)
def admin_update_question_feedback(
    item_id: int,
    updates: schemas.QuestionFeedbackUpdate,
    db: Session = Depends(get_db),
    _: bool = Depends(require_admin),
):
    item = _get_or_404(db, models.QuestionFeedback, item_id, "Feedback")
    for field, value in updates.model_dump(exclude_unset=True).items():
        setattr(item, field, value)
    db.commit()
    db.refresh(item)
    return item


@app.delete("/api/admin/question-feedback/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_question_feedback(item_id: int, db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    db.delete(_get_or_404(db, models.QuestionFeedback, item_id, "Feedback"))
    db.commit()
    return None


# --- Add to calendar (Practice) ---------------------------------------------
#
# The "Apple / Outlook" button's .ics, served from a real URL: a file built
# in the page (a blob: download) never opens on iOS, in Safari or Chrome
# (Karson, 2026-12). Built from the practice itself -- nothing is stored --
# with the film's link made here from its story id, so this can't be used to
# put an arbitrary link in someone's calendar.

def _ics_text(value: str) -> str:
    return value.replace("\\", "\\\\").replace("\n", "\\n").replace(",", "\\,").replace(";", "\\;")


def _ics_fold(line: str) -> str:
    return "\r\n ".join(line[i:i + 74] for i in range(0, len(line), 74)) or line


def _html_escape(value: str) -> str:
    return value.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")


@app.get("/api/calendar/practice.ics")
def practice_calendar(
    request: Request,
    title: str = Query(..., min_length=1, max_length=300),
    start: str = Query(..., pattern=r"^\d{8}T\d{6}Z$"),
    end: str = Query(..., pattern=r"^\d{8}T\d{6}Z$"),
    story: int = Query(...),
    instruction: str = Query("", max_length=2000),
    example: List[str] = Query(default=[]),
):
    examples = [e.strip()[:1000] for e in example if e.strip()][:8]
    # The site's own address: behind Vercel's routing (or a dev proxy) the
    # forwarded host and scheme, else this request's.
    host = request.headers.get("x-forwarded-host") or request.headers.get("host") or request.url.netloc
    scheme = request.headers.get("x-forwarded-proto") or request.url.scheme
    link = f"{scheme}://{host.split(',')[0].strip()}/?view=capsule&story={story}"
    lead = "The film on LGN Cinema:"
    plain = "\n".join(
        [instruction.strip()]
        + (["", "For example:"] + [f"\u2022 {e}" for e in examples] if examples else [])
        + ["", f"{lead} {link}"]
    )
    html = (
        f"<p>{_html_escape(instruction.strip())}</p>"
        + (f"<p>For example:</p><ul>{''.join(f'<li>{_html_escape(e)}</li>' for e in examples)}</ul>" if examples else "")
        + f'<p>{lead} <a href="{_html_escape(link)}">{_html_escape(link)}</a></p>'
    )
    stamp = datetime.utcnow().strftime("%Y%m%dT%H%M%SZ")
    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//LGN Cinema//Practice//EN",
        "BEGIN:VEVENT",
        f"UID:{stamp}-{secrets.token_hex(4)}@lgncinema.org",
        f"DTSTAMP:{stamp}",
        f"DTSTART:{start}",
        f"DTEND:{end}",
        f"SUMMARY:{_ics_text(title.strip())}",
        f"DESCRIPTION:{_ics_text(plain)}",
        f"X-ALT-DESC;FMTTYPE=text/html:{_ics_text(f'<html><body>{html}</body></html>')}",
        f"URL:{link}",
        "END:VEVENT",
        "END:VCALENDAR",
    ]
    return Response(
        content="\r\n".join(_ics_fold(line) for line in lines) + "\r\n",
        media_type="text/calendar; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="practice.ics"', "Cache-Control": "private, no-store"},
    )


# --- "Report this story" (Storyboard) ----------------------------------------

@app.post("/api/submissions/storyboard-report", status_code=status.HTTP_201_CREATED)
def submit_story_report(report: schemas.StoryReportCreate, db: Session = Depends(get_db)):
    """A visitor's report on a story on the public Storyboard: why, and an
    optional note. Only stories the public can see can be reported. Nothing
    is public; it waits in the admin's Story reports."""
    if _clean(report.website):
        # The bot trap was filled in: look successful, store nothing.
        return {"ok": True}
    note = _clean(report.note)
    if not report.reasons and not note:
        raise HTTPException(status_code=422, detail="Choose what's wrong, or add a note.")
    Sub = models.StoryboardSubmission
    story = (
        db.query(Sub.id)
        .filter(Sub.id == report.submission_id, *_public_story_filter())
        .first()
    )
    if story is None:
        raise HTTPException(status_code=404, detail="That story isn't available.")
    db.add(models.StoryboardReport(
        submission_id=story.id,
        reasons=",".join(dict.fromkeys(report.reasons)) or None,
        note=note,
    ))
    db.commit()
    return {"ok": True}


def _story_report(report: models.StoryboardReport, story: Optional[models.StoryboardSubmission], film: Optional[str]) -> schemas.StoryReport:
    return schemas.StoryReport(
        id=report.id,
        submission_id=report.submission_id,
        reasons=[r for r in (report.reasons or "").split(",") if r],
        note=report.note,
        status=report.status,
        admin_note=report.admin_note,
        created_at=report.created_at,
        story_content=story.content if story else None,
        story_author=story.author_name if story else None,
        story_film=film,
        story_capsule_id=story.capsule_id if story else None,
        story_status=story.review_status if story else None,
    )


@app.get("/api/admin/storyboard-reports", response_model=List[schemas.StoryReport])
def admin_list_story_reports(db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    """Every report, newest first, with the story as it reads now."""
    Sub = models.StoryboardSubmission
    rows = (
        db.query(models.StoryboardReport, Sub, models.Capsule.title)
        .outerjoin(Sub, Sub.id == models.StoryboardReport.submission_id)
        .outerjoin(models.Capsule, models.Capsule.id == Sub.capsule_id)
        .options(defer(Sub.photo))
        .order_by(models.StoryboardReport.created_at.desc(), models.StoryboardReport.id.desc())
        .all()
    )
    return [_story_report(report, story, title or (story.film_title if story else None)) for report, story, title in rows]


@app.get("/api/admin/storyboard-reports/waiting")
def admin_story_reports_waiting(db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    waiting = db.query(func.count(models.StoryboardReport.id)).filter(models.StoryboardReport.status == "new").scalar()
    return {"waiting": waiting or 0}


@app.patch("/api/admin/storyboard-reports/{item_id}", response_model=schemas.StoryReport)
def admin_update_story_report(
    item_id: int,
    updates: schemas.StoryReportUpdate,
    db: Session = Depends(get_db),
    _: bool = Depends(require_admin),
):
    report = _get_or_404(db, models.StoryboardReport, item_id, "Report")
    for field, value in updates.model_dump(exclude_unset=True).items():
        setattr(report, field, value)
    db.commit()
    db.refresh(report)
    story = db.query(models.StoryboardSubmission).options(defer(models.StoryboardSubmission.photo)).get(report.submission_id)
    capsule = db.query(models.Capsule.title).filter(models.Capsule.id == story.capsule_id).first() if story and story.capsule_id else None
    return _story_report(report, story, capsule.title if capsule else (story.film_title if story else None))


@app.delete("/api/admin/storyboard-reports/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_story_report(item_id: int, db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    db.delete(_get_or_404(db, models.StoryboardReport, item_id, "Report"))
    db.commit()
    return None


# --- "Improve this section" (Behind the film) -------------------------------

@app.post("/api/submissions/section-feedback", status_code=status.HTTP_201_CREATED)
def submit_section_feedback(feedback: schemas.SectionFeedbackCreate, db: Session = Depends(get_db)):
    """Something to add to or correct in one Behind the film section of a
    published story, where the visitor learned it (optional) and an email to
    follow up. Nothing is public; it waits in the admin."""
    if _clean(feedback.website):
        # The bot trap was filled in: look successful, store nothing.
        return {"ok": True}
    message = _clean(feedback.message)
    if not message:
        raise HTTPException(status_code=422, detail="Tell us what you know, or what isn't right.")
    email = _clean(feedback.email)
    if not email:
        raise HTTPException(status_code=422, detail="Add your email, so we can follow up.")
    if not _EMAIL_RE.fullmatch(email):
        raise HTTPException(status_code=422, detail="That email address doesn't look right.")
    if feedback.tmdb_id is not None:
        # Any other film (Beyond the Screen): gone with the feature, like its pages.
        if not features.enabled(db, features.BEYOND):
            raise HTTPException(status_code=404, detail="Not found.")
        capsule_id, tmdb_id, film_title = None, feedback.tmdb_id, _clean(feedback.film_title)
    else:
        capsule = db.query(models.Capsule).filter(
            models.Capsule.id == feedback.capsule_id, _published_filter()
        ).first()
        if capsule is None:
            raise HTTPException(status_code=404, detail="That story isn't available.")
        capsule_id, tmdb_id, film_title = capsule.id, None, capsule.title
    db.add(models.SectionFeedback(
        capsule_id=capsule_id, tmdb_id=tmdb_id, film_title=film_title, section=feedback.section, message=message,
        source=_clean(feedback.source), email=email,
    ))
    db.commit()
    notify.note(
        f"LGN Library: something to add to Behind the film ({film_title or 'a film'})",
        f"Film: {film_title or 'unknown'}\nSection: {feedback.section}\nWhat they know: {message}\n"
        f"Where they learned it: {_clean(feedback.source) or '(not said)'}\nTheir email: {email}\n\n"
        "Nothing is public. Open the admin: Site pages > Feedback.",
    )
    return {"ok": True}


@app.get("/api/admin/section-feedback", response_model=List[schemas.SectionFeedback])
def admin_list_section_feedback(capsule_id: Optional[int] = None, tmdb_id: Optional[int] = None,
                                db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    query = _about_film(db.query(models.SectionFeedback), models.SectionFeedback, capsule_id, tmdb_id)
    return query.order_by(
        models.SectionFeedback.created_at.desc(), models.SectionFeedback.id.desc()
    ).all()


@app.patch("/api/admin/section-feedback/{item_id}", response_model=schemas.SectionFeedback)
def admin_update_section_feedback(
    item_id: int,
    updates: schemas.QuestionFeedbackUpdate,
    db: Session = Depends(get_db),
    _: bool = Depends(require_admin),
):
    item = _get_or_404(db, models.SectionFeedback, item_id, "Feedback")
    for field, value in updates.model_dump(exclude_unset=True).items():
        setattr(item, field, value)
    db.commit()
    db.refresh(item)
    return item


@app.delete("/api/admin/section-feedback/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_section_feedback(item_id: int, db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    db.delete(_get_or_404(db, models.SectionFeedback, item_id, "Feedback"))
    db.commit()
    return None


# --- A witness through time --------------------------------------------------

def _witness_entries(db: Session) -> List[models.WitnessEntry]:
    order = {era: i for i, era in enumerate(schemas.WITNESS_ERAS)}
    rows = db.query(models.WitnessEntry).order_by(models.WitnessEntry.position, models.WitnessEntry.id).all()
    return sorted(rows, key=lambda r: order.get(r.era, len(order)))


@app.get("/api/witness", response_model=List[schemas.WitnessEntry])
def get_witness(response: Response, db: Session = Depends(get_db)):
    """The quotes on "A witness through time", era by era."""
    response.headers["Cache-Control"] = PUBLIC_CONTENT_CACHE
    return _witness_entries(db)


@app.get("/api/admin/witness", response_model=List[schemas.WitnessEntry])
def admin_get_witness(db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    return _witness_entries(db)


@app.post("/api/admin/witness_entries", response_model=schemas.WitnessEntry, status_code=status.HTTP_201_CREATED)
def admin_create_witness_entry(entry: schemas.WitnessEntryCreate, db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    last = db.query(func.max(models.WitnessEntry.position)).filter(models.WitnessEntry.era == entry.era).scalar()
    item = models.WitnessEntry(**entry.model_dump(), position=(last or 0) + 1)
    db.add(item)
    db.commit()
    db.refresh(item)
    return item


@app.patch("/api/admin/witness_entries/{item_id}", response_model=schemas.WitnessEntry)
def admin_update_witness_entry(
    item_id: int,
    updates: schemas.WitnessEntryUpdate,
    db: Session = Depends(get_db),
    _: bool = Depends(require_admin),
):
    item = _get_or_404(db, models.WitnessEntry, item_id, "Quote")
    for field, value in updates.model_dump(exclude_unset=True).items():
        setattr(item, field, value)
    db.commit()
    db.refresh(item)
    return item


@app.delete("/api/admin/witness_entries/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_witness_entry(item_id: int, db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    db.delete(_get_or_404(db, models.WitnessEntry, item_id, "Quote"))
    db.commit()
    return None


# --- Universal guide --------------------------------------------------------

def _guide_texts(db: Session) -> schemas.GuideTexts:
    rows = {r.key: r.value for r in db.query(models.GuideText).all()}
    return schemas.GuideTexts(**{k: rows.get(k, "") for k in schemas.GUIDE_TEXT_KEYS})


@app.get("/api/guide", response_model=schemas.GuideTexts)
def get_guide(response: Response, db: Session = Depends(get_db)):
    """The Universal guide and the intros every story's Reflect and Practice
    share. Cached at the edge (PUBLIC_CONTENT_CACHE)."""
    response.headers["Cache-Control"] = PUBLIC_CONTENT_CACHE
    return _guide_texts(db)


@app.get("/api/admin/guide", response_model=schemas.GuideTexts)
def admin_get_guide(db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    return _guide_texts(db)


@app.put("/api/admin/guide", response_model=schemas.GuideTexts)
def admin_put_guide(texts: schemas.GuideTexts, db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    """Replace the Universal guide's text (live at once)."""
    for key, value in texts.model_dump().items():
        row = db.get(models.GuideText, key)
        if row is None:
            db.add(models.GuideText(key=key, value=value))
        elif row.value != value:
            row.value = value
    db.commit()
    return _guide_texts(db)


# --- About pages -----------------------------------------------------------

def _legal_text(content: schemas.AboutContent) -> list:
    """The legal page's text, in order, to tell whether a publish changes it."""
    return [(s.page, s.heading, s.body) for s in content.sections if s.page in schemas.LEGAL_PAGES]


def _published_about(db: Session) -> Optional[schemas.AboutContent]:
    published = db.get(models.AboutPublished, 1)
    return schemas.AboutContent.model_validate_json(published.content) if published else None


def _about_content(db: Session) -> schemas.AboutContent:
    """The working copy. Its legal "Last updated" is the published one while
    the legal text is unchanged, and now once it has been edited -- what a
    publish would set."""
    sections = db.query(models.AboutSection).order_by(
        models.AboutSection.page, models.AboutSection.position, models.AboutSection.id
    ).all()
    people = db.query(models.Person).order_by(
        models.Person.category, models.Person.position, models.Person.id
    ).all()
    content = schemas.AboutContent(sections=sections, people=people)
    published = _published_about(db)
    if published is not None and _legal_text(published) == _legal_text(content):
        content.legal_updated_at = published.legal_updated_at
    elif _legal_text(content):
        content.legal_updated_at = datetime.utcnow()
    return content


def _about_snapshot_json(content: schemas.AboutContent) -> str:
    """The snapshot as stored (compared as parsed content, never as text)."""
    return json.dumps(content.model_dump(mode="json"), sort_keys=True, ensure_ascii=False)


def _about_admin(db: Session) -> schemas.AdminAboutContent:
    working = _about_content(db)
    published = db.get(models.AboutPublished, 1)
    snapshot = _published_about(db)
    return schemas.AdminAboutContent(
        **working.model_dump(),
        published_at=published.published_at if published else None,
        has_unpublished_changes=snapshot is None or snapshot.model_dump() != working.model_dump(),
    )


@app.get("/api/about", response_model=schemas.AboutContent)
def get_about(response: Response, db: Session = Depends(get_db)):
    """The About pages' text as last published (see AboutPublished). Before
    the first publish there is no snapshot, and the working copy is served."""
    response.headers["Cache-Control"] = PUBLIC_CONTENT_CACHE
    published = db.get(models.AboutPublished, 1)
    if published is None:
        return _about_content(db)
    return schemas.AboutContent.model_validate_json(published.content)


@app.get("/api/admin/about", response_model=schemas.AdminAboutContent)
def admin_get_about(db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    """The working copy (what the admin edits and previews) and its status."""
    return _about_admin(db)


@app.post("/api/admin/about/publish", response_model=schemas.AdminAboutContent)
def admin_publish_about(db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    """Make the working copy what the public About pages show."""
    snapshot = _about_snapshot_json(_about_content(db))
    published = db.get(models.AboutPublished, 1)
    if published is None:
        db.add(models.AboutPublished(id=1, content=snapshot, published_at=datetime.utcnow()))
    else:
        published.content = snapshot
        published.published_at = datetime.utcnow()
    db.commit()
    return _about_admin(db)


@app.post("/api/admin/about/discard", response_model=schemas.AdminAboutContent)
def admin_discard_about(db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    """Throw away unpublished edits: put the working copy back to the
    published snapshot (same ids, so nothing else needs to change)."""
    published = db.get(models.AboutPublished, 1)
    if published is None:
        raise HTTPException(status_code=409, detail="The About pages haven't been published yet, so there's nothing to go back to.")
    content = schemas.AboutContent.model_validate_json(published.content)
    db.query(models.AboutSection).delete()
    db.query(models.Person).delete()
    for s in content.sections:
        db.add(models.AboutSection(**s.model_dump()))
    for p in content.people:
        db.add(models.Person(**p.model_dump()))
    db.commit()
    return _about_admin(db)


@app.post("/api/admin/about/sections", response_model=schemas.AboutSection, status_code=status.HTTP_201_CREATED)
def admin_create_about_section(
    section: schemas.AboutSectionCreate,
    db: Session = Depends(get_db),
    _: bool = Depends(require_admin),
):
    last = db.query(func.max(models.AboutSection.position)).filter(models.AboutSection.page == section.page).scalar()
    item = models.AboutSection(**section.model_dump(), position=(last or 0) + 1)
    db.add(item)
    db.commit()
    db.refresh(item)
    return item


@app.patch("/api/admin/about_sections/{item_id}", response_model=schemas.AboutSection)
def admin_update_about_section(
    item_id: int,
    updates: schemas.AboutSectionUpdate,
    db: Session = Depends(get_db),
    _: bool = Depends(require_admin),
):
    item = _get_or_404(db, models.AboutSection, item_id, "Section")
    for field, value in updates.model_dump(exclude_unset=True).items():
        setattr(item, field, value)
    db.commit()
    db.refresh(item)
    return item


@app.delete("/api/admin/about_sections/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_about_section(item_id: int, db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    db.delete(_get_or_404(db, models.AboutSection, item_id, "Section"))
    db.commit()
    return None


@app.post("/api/admin/about/people", response_model=schemas.Person, status_code=status.HTTP_201_CREATED)
def admin_create_person(
    person: schemas.PersonCreate,
    db: Session = Depends(get_db),
    _: bool = Depends(require_admin),
):
    last = db.query(func.max(models.Person.position)).filter(models.Person.category == person.category).scalar()
    item = models.Person(**person.model_dump(), position=(last or 0) + 1)
    db.add(item)
    db.commit()
    db.refresh(item)
    return item


@app.patch("/api/admin/people/{item_id}", response_model=schemas.Person)
def admin_update_person(
    item_id: int,
    updates: schemas.PersonUpdate,
    db: Session = Depends(get_db),
    _: bool = Depends(require_admin),
):
    item = _get_or_404(db, models.Person, item_id, "Person")
    for field, value in updates.model_dump(exclude_unset=True).items():
        setattr(item, field, value)
    db.commit()
    db.refresh(item)
    return item


@app.delete("/api/admin/people/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_person(item_id: int, db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    db.delete(_get_or_404(db, models.Person, item_id, "Person"))
    db.commit()
    return None


# --- Reflections -----------------------------------------------------------

@app.post(
    "/api/admin/capsules/{capsule_id}/reflections",
    response_model=schemas.Reflection,
    status_code=status.HTTP_201_CREATED,
)
def admin_create_reflection(
    capsule_id: int,
    reflection: schemas.ReflectionCreate,
    db: Session = Depends(get_db),
    _: bool = Depends(require_admin),
):
    return add_reflection(capsule_id=capsule_id, reflection=reflection, db=db, _=True)


_LINK = re.compile(r"(https?://|www\.|\b[a-z0-9-]+\.(com|net|org|io|ru|xyz|info|biz|top|link)\b)", re.I)
_REPEATED_CHARS = re.compile(r"(.)\1{6,}")


def _normalise(text: Optional[str]) -> str:
    return re.sub(r"\s+", " ", (text or "").strip().lower())


class _SpamContext:
    """What the spam hints compare each submission against: how often each
    text and each email occurs across all storyboard submissions. Built once
    per admin list request from a light query (no photos)."""

    def __init__(self, db: Session):
        Sub = models.StoryboardSubmission
        rows = db.query(Sub.id, Sub.content, Sub.author_email, Sub.created_at).all()
        self.texts = Counter(_normalise(r.content) for r in rows if r.content)
        self.emails = {}
        for r in rows:
            if r.author_email:
                self.emails.setdefault(r.author_email.lower(), []).append(r.created_at)

    def reasons(self, row: models.StoryboardSubmission) -> List[str]:
        out = []
        text = row.content or ""
        if _LINK.search(text):
            out.append("Contains a link")
        if text and self.texts.get(_normalise(text), 0) > 1:
            out.append("Same text as another submission")
        letters = [c for c in text if c.isalpha()]
        if len(letters) >= 20 and sum(c.isupper() for c in letters) / len(letters) > 0.7:
            out.append("Mostly capital letters")
        if _REPEATED_CHARS.search(text):
            out.append("Long run of one character")
        if len(text.strip()) < 8:
            out.append("Very short")
        if row.author_email and row.created_at:
            times = self.emails.get(row.author_email.lower(), [])
            near = [t for t in times if t and abs(t - row.created_at) <= timedelta(hours=24)]
            if len(near) >= 3:
                out.append(f"{len(near)} submissions from this email within a day")
        return out


def _admin_item(
    row: models.StoryboardSubmission, has_photo: bool, spam: Optional[_SpamContext] = None
) -> schemas.StoryboardAdminItem:
    return schemas.StoryboardAdminItem(
        id=row.id,
        capsule_id=row.capsule_id,
        film_title=row.film_title,
        film_year=row.film_year,
        tmdb_id=row.tmdb_id,
        content=row.content,
        author_name=row.author_name,
        author_location=row.author_location,
        is_anonymous=bool(row.is_anonymous),
        consent_to_share=bool(row.consent_to_share),
        status=row.review_status,
        has_photo=bool(has_photo),
        created_at=row.created_at,
        reviewed_at=row.reviewed_at,
        dimension=row.dimension,
        engagement=row.engagement,
        extra_films=_tagged_films(row),
        author_last_name=row.author_last_name,
        author_email=row.author_email,
        spam_reasons=spam.reasons(row) if spam else [],
    )


@app.get("/api/admin/storyboard", response_model=List[schemas.StoryboardAdminItem])
def admin_list_storyboard(
    capsule_id: Optional[int] = None,
    tmdb_id: Optional[int] = None,
    status_filter: Optional[schemas.StoryboardStatus] = None,
    db: Session = Depends(get_db),
    _: bool = Depends(require_admin),
):
    """The review queue, for one story, other films (capsule_id 0), one Go Beyond
    film (tmdb_id) or (neither) all of them.
    Pending submissions oldest first (first in, first reviewed); approved and
    declined newest first. Never loads photo bytes. Each item carries spam
    hints for the reviewer."""
    Sub = models.StoryboardSubmission
    query = db.query(Sub, Sub.photo.isnot(None).label("has_photo")).options(defer(Sub.photo))
    if capsule_id == 0:  # "Other films": stories about films that aren't LGN's
        query = query.filter(Sub.capsule_id.is_(None))
    elif capsule_id is not None:
        query = query.filter(Sub.capsule_id == capsule_id)
    if tmdb_id is not None:
        query = query.filter(Sub.capsule_id.is_(None), Sub.tmdb_id == tmdb_id)
    if status_filter == "pending":
        query = query.filter(Sub.reviewed_at.is_(None), Sub.is_approved.is_(False))
        query = query.order_by(Sub.created_at.asc(), Sub.id.asc())
    else:
        if status_filter == "approved":
            query = query.filter(Sub.is_approved.is_(True))
        elif status_filter == "declined":
            query = query.filter(Sub.reviewed_at.isnot(None), Sub.is_approved.is_(False))
        query = query.order_by(Sub.created_at.desc(), Sub.id.desc())
    spam = _SpamContext(db)
    return [_admin_item(row, has_photo, spam) for row, has_photo in query.all()]


@app.get("/api/admin/storyboard/pending-counts", response_model=dict[int, int])
def admin_storyboard_pending_counts(db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    """{capsule_id: pending count}, for the portal's badges; 0 counts stories
    about other films. Capsules with nothing pending are omitted. One indexed
    GROUP BY."""
    Sub = models.StoryboardSubmission
    rows = (
        db.query(Sub.capsule_id, func.count(Sub.id))
        .filter(Sub.reviewed_at.is_(None), Sub.is_approved.is_(False))
        .group_by(Sub.capsule_id)
        .all()
    )
    return {capsule_id or 0: count for capsule_id, count in rows}


@app.get("/api/admin/storyboard/{item_id}/photo")
def admin_storyboard_photo(item_id: int, db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    """Any submission's photo, approved or not -- reviewers need to see it."""
    row = db.query(models.StoryboardSubmission.photo).filter(models.StoryboardSubmission.id == item_id).first()
    if not row or not row.photo:
        raise HTTPException(status_code=404, detail="Photo not found.")
    return Response(content=row.photo, media_type=_photo_media_type(row.photo), headers={"Cache-Control": "private, no-store"})


@app.patch("/api/admin/storyboard/{item_id}", response_model=schemas.StoryboardAdminItem)
def admin_moderate_storyboard(
    item_id: int,
    moderation: schemas.StoryboardModeration,
    db: Session = Depends(get_db),
    _: bool = Depends(require_admin),
):
    """Approve or decline one submission, tag it Self / Neighbor / World,
    and/or correct its text, name, city or film as typed. A decision either
    way takes it out of the pending queue; approving a declined one, or hiding
    an approved one, also works. An edit alone changes no status, and shows at
    once on an approved story. Consent is not editable here -- it belongs to
    the author."""
    Sub = models.StoryboardSubmission
    item = (
        db.query(Sub).options(defer(Sub.photo)).filter(Sub.id == item_id).first()
    )
    if not item:
        raise HTTPException(status_code=404, detail="Storyboard submission not found.")
    changes = moderation.model_dump(exclude_unset=True)
    if "is_approved" in changes and changes["is_approved"] is not None:
        item.is_approved = changes["is_approved"]
        item.reviewed_at = datetime.utcnow()
    if "dimension" in changes:
        item.dimension = changes["dimension"]
    edits = {
        key: _clean(changes[key])
        for key in ("content", "author_name", "author_last_name", "author_location", "film_title", "film_year")
        if key in changes
    }
    if "content" in edits and not edits["content"]:
        raise HTTPException(status_code=422, detail="The story can't be empty.")
    if "film_title" in edits or "film_year" in edits:
        # An LGN film, or one chosen from the film search, has its own title.
        if item.capsule_id is not None or item.tmdb_id is not None:
            raise HTTPException(status_code=422, detail="Only a film the author typed in can be edited.")
        if "film_title" in edits and not edits["film_title"]:
            raise HTTPException(status_code=422, detail="The film needs a title.")
    for key, value in edits.items():
        setattr(item, key, value)
    db.commit()
    db.refresh(item)
    has_photo = db.query(Sub.photo.isnot(None)).filter(Sub.id == item_id).scalar()
    return _admin_item(item, has_photo, _SpamContext(db))


def _declined(db: Session):
    Sub = models.StoryboardSubmission
    return db.query(Sub).filter(Sub.reviewed_at.isnot(None), Sub.is_approved.is_(False))


# Declared before /{item_id} so "declined" is not read as an item id.
@app.delete("/api/admin/storyboard/declined", response_model=dict[str, int])
def admin_delete_declined_storyboard(
    capsule_id: Optional[int] = None,
    tmdb_id: Optional[int] = None,
    db: Session = Depends(get_db),
    _: bool = Depends(require_admin),
):
    """Permanently delete every declined submission, for one story, one Go Beyond
    film (tmdb_id) or (neither) all of them. Returns {"deleted": n}."""
    query = _declined(db)
    if capsule_id == 0:  # "Other films", as in the list above
        query = query.filter(models.StoryboardSubmission.capsule_id.is_(None))
    elif capsule_id is not None:
        query = query.filter(models.StoryboardSubmission.capsule_id == capsule_id)
    if tmdb_id is not None:
        query = query.filter(models.StoryboardSubmission.capsule_id.is_(None), models.StoryboardSubmission.tmdb_id == tmdb_id)
    deleted = query.delete(synchronize_session=False)
    db.commit()
    return {"deleted": deleted}


@app.delete("/api/admin/storyboard/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_storyboard(item_id: int, db: Session = Depends(get_db), _: bool = Depends(require_admin)):
    """Permanently delete one submission, its photo and any reports about it,
    whatever its status (the admin asks for confirmation first)."""
    item = _get_or_404(db, models.StoryboardSubmission, item_id, "Storyboard submission")
    db.delete(item)
    db.commit()
    return None


@app.patch("/api/admin/reflections/{item_id}", response_model=schemas.Reflection)
def admin_update_reflection(
    item_id: int,
    updates: schemas.ReflectionUpdate,
    db: Session = Depends(get_db),
    _: bool = Depends(require_admin),
):
    item = _get_or_404(db, models.Reflection, item_id, "Reflection")
    for field, value in updates.model_dump(exclude_unset=True).items():
        setattr(item, field, value)
    db.commit()
    db.refresh(item)
    return item


@app.delete("/api/admin/reflections/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_reflection(
    item_id: int,
    db: Session = Depends(get_db),
    _: bool = Depends(require_admin),
):
    db.delete(_get_or_404(db, models.Reflection, item_id, "Reflection"))
    db.commit()
    return None


# --- Practices -------------------------------------------------------------

@app.post(
    "/api/admin/capsules/{capsule_id}/practices",
    response_model=schemas.Practice,
    status_code=status.HTTP_201_CREATED,
)
def admin_create_practice(
    capsule_id: int,
    practice: schemas.PracticeCreate,
    db: Session = Depends(get_db),
    _: bool = Depends(require_admin),
):
    return add_practice(capsule_id=capsule_id, practice=practice, db=db, _=True)


@app.patch("/api/admin/practices/{item_id}", response_model=schemas.Practice)
def admin_update_practice(
    item_id: int,
    updates: schemas.PracticeUpdate,
    db: Session = Depends(get_db),
    _: bool = Depends(require_admin),
):
    item = _get_or_404(db, models.Practice, item_id, "Practice")
    for field, value in updates.model_dump(exclude_unset=True).items():
        setattr(item, field, value)
    db.commit()
    db.refresh(item)
    return item


@app.delete("/api/admin/practices/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_practice(
    item_id: int,
    db: Session = Depends(get_db),
    _: bool = Depends(require_admin),
):
    db.delete(_get_or_404(db, models.Practice, item_id, "Practice"))
    db.commit()
    return None

# Geme -- Practice > Keep Exploring > Take It Inward
#
# Geme's chat is stateless on the server: the frontend replays the transcript on
# every turn and nothing a visitor types is written to the database.

def _geme_system_prompt(capsule_id: int | None, db: Session, persona: str | None = None) -> str:
    """System prompt for a capsule, so Geme knows what was just watched."""
    if capsule_id is None:
        return geme.build_system_prompt(persona=persona)

    capsule = db.query(models.Capsule).filter(models.Capsule.id == capsule_id).first()
    if not capsule:
        raise HTTPException(status_code=404, detail="Capsule not found")

    practice = None
    try:
        practices = capsule.practices or []
        practice = practices[0] if practices else None
    except Exception as e:
        print(f"Error fetching practices relation for Geme: {e}")

    return geme.build_system_prompt(capsule=capsule, practice=practice, persona=persona)


def _geme_tuning(payload: schemas.GemeChatRequest) -> schemas.GemeTuning:
    """The caller's draft settings, or an empty set when tuning is switched off.

    Overrides let a client supply Geme's whole system prompt, so they are honoured
    only where GEME_DEBUG says it is safe. Elsewhere they are ignored rather than
    rejected, so a stale panel can't break an ordinary conversation.
    """
    if payload.tuning and geme.debug_enabled():
        return payload.tuning
    return schemas.GemeTuning()


def _geme_client():
    client = geme.get_client()
    if client is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Geme is not configured on this server (no ANTHROPIC_API_KEY set)."
        )
    return client


def _geme_error_detail(exc: Exception) -> str:
    """Map an SDK failure onto something safe to show a visitor."""
    if isinstance(exc, anthropic.RateLimitError):
        return "Geme is talking with a lot of people right now. Try again in a moment."
    if isinstance(exc, (anthropic.AuthenticationError, anthropic.PermissionDeniedError)):
        return "Geme isn't set up correctly on this server."
    if isinstance(exc, anthropic.APIConnectionError):
        return "Geme couldn't be reached. Check your connection and try again."
    return "Geme couldn't finish that thought. Try again."


@app.get("/api/geme/status", response_model=schemas.GemeStatus)
def geme_status():
    """Whether the Geme chat is available, so the frontend can hide it if not."""
    return schemas.GemeStatus(enabled=geme.is_enabled(), debug=geme.debug_enabled())


@app.get("/api/geme/config", response_model=schemas.GemeConfig)
def geme_config(capsule_id: int | None = None, db: Session = Depends(get_db)):
    """Geme's current persona and parameters, for the dev tuning panel to edit."""
    if not geme.debug_enabled():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Geme tuning is not enabled on this server."
        )

    config = geme.defaults()
    return schemas.GemeConfig(
        **config,
        assembled_system_prompt=_geme_system_prompt(capsule_id, db),
    )


@app.post("/api/geme/chat", response_model=schemas.GemeChatResponse)
async def geme_chat(payload: schemas.GemeChatRequest, db: Session = Depends(get_db)):
    """One Geme turn, returned whole. The streaming route is what the UI uses."""
    client = _geme_client()
    tuning = _geme_tuning(payload)
    system = _geme_system_prompt(payload.capsule_id, db, persona=tuning.persona)
    messages = geme.build_messages(
        payload.messages,
        opening_turn=tuning.opening_turn,
        max_turns=tuning.max_turns,
        max_chars=tuning.max_chars_per_turn,
    )

    try:
        response = await client.messages.create(**geme.request_kwargs(
            system, messages,
            model=tuning.model, max_tokens=tuning.max_tokens, effort=tuning.effort,
        ))
    except anthropic.APIError as e:
        print(f"Geme chat error: {e}")
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=_geme_error_detail(e))

    text = "".join(block.text for block in response.content if block.type == "text")
    reply, next_step = geme.split_next_step(text)
    return schemas.GemeChatResponse(reply=reply, next_step=next_step)


@app.post("/api/geme/chat/stream")
async def geme_chat_stream(payload: schemas.GemeChatRequest, db: Session = Depends(get_db)):
    """Server-sent events: `delta` as Geme types, then one `done` (or `error`)."""
    client = _geme_client()
    tuning = _geme_tuning(payload)
    system = _geme_system_prompt(payload.capsule_id, db, persona=tuning.persona)
    messages = geme.build_messages(
        payload.messages,
        opening_turn=tuning.opening_turn,
        max_turns=tuning.max_turns,
        max_chars=tuning.max_chars_per_turn,
    )
    kwargs = geme.request_kwargs(
        system, messages,
        model=tuning.model, max_tokens=tuning.max_tokens, effort=tuning.effort,
    )

    async def events():
        step_filter = geme.NextStepFilter()
        try:
            async with client.messages.stream(**kwargs) as stream:
                async for chunk in stream.text_stream:
                    visible = step_filter.feed(chunk)
                    if visible:
                        yield f"data: {json.dumps({'type': 'delta', 'text': visible})}\n\n"

            tail = step_filter.flush()
            if tail:
                yield f"data: {json.dumps({'type': 'delta', 'text': tail})}\n\n"
            yield f"data: {json.dumps({'type': 'done', 'next_step': step_filter.next_step})}\n\n"
        except anthropic.APIError as e:
            print(f"Geme stream error: {e}")
            yield f"data: {json.dumps({'type': 'error', 'message': _geme_error_detail(e)})}\n\n"
        except Exception as e:
            print(f"Geme stream error: {e}")
            yield f"data: {json.dumps({'type': 'error', 'message': _geme_error_detail(e)})}\n\n"

    return StreamingResponse(
        events(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            # Tell nginx-style proxies not to buffer, or the stream arrives at once.
            "X-Accel-Buffering": "no",
        },
    )
