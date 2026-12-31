"""The switch for AI-started guides on outside films. The pipeline itself (research,
writing, review) is app/film_pipeline.py; the model calls are app/film_llm.py.

Controls, all server-side (settings and the database), never the client:
  * The admin's "AI-started guides" flag (features.AI_GUIDES) is the switch: off, no guide is written for a
    visitor and AI-started sections show Universal. Until it is set, FILM_AI_ENABLED decides; unset, that is
    on in development (with sample guides and no model) and off everywhere else.
  * A real model needs a key (ANTHROPIC_API_KEY, as Geme does). Without one, development writes
    clearly marked [Sample] guides and everywhere else the AI-started level is simply not offered.
  * FILM_AI_MONTHLY_CAP bounds the jobs visitors start in a month, a share each day, unused days
    rolling over (film_pipeline.cap_reached).
"""

from __future__ import annotations

import time
from typing import Optional

from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app import features, film_llm, film_models, film_pipeline, models, notify
from app.config import settings
from app.database import Base

def ai_enabled(db: Session) -> bool:
    """The "AI-started guides" flag (its default: FILM_AI_ENABLED, see features.py)."""
    return features.enabled(db, features.AI_GUIDES)


def can_generate(db: Session) -> bool:
    """Switched on, and something can answer: Claude, or sample answers in development."""
    return ai_enabled(db) and film_llm.get_llm() is not None


# ------------------------------------------------------------------ a dry run


def scratch_copy(real_db: Optional[Session], picks: Optional[dict] = None) -> Session:
    """A throwaway in-memory database holding the real one's prompts (so wording LGN edited is what runs) and
    model picks, with `picks` laid over them slot by slot. With no real database, the doc's prompts and the
    server's models."""
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    scratch = sessionmaker(bind=engine)()
    chosen: dict = {}
    if real_db is not None:
        try:
            for row in real_db.query(models.FilmAiPrompt).all():
                scratch.add(models.FilmAiPrompt(name=row.name, version=row.version, body=row.body, note=row.note, active=row.active))
            chosen = film_models.saved(real_db)
        except Exception:  # noqa: BLE001 -- no tables yet: the doc's prompts and the server's models
            real_db.rollback()
    scratch.commit()
    film_models.save(scratch, {**chosen, **(picks or {})})
    return scratch


async def dry_run(real_db: Optional[Session], film: dict, llm, picks: Optional[dict] = None) -> dict:
    """Take one film through the pipeline in a scratch database: nothing is saved, nobody is emailed, and it
    doesn't count against the month. What it produced, for the admin's dry run and the command line."""
    db = scratch_copy(real_db, picks)
    try:
        ext = models.ExternalFilm(tmdb_id=film["tmdb_id"])
        db.add(ext)
        db.commit()
        started = time.monotonic()
        with notify.quiet():
            status = await film_pipeline.start_or_resume(db, ext, film, llm=llm, trigger="cli", budget=None)
        return run_result(db, ext, film, status, time.monotonic() - started)
    finally:
        db.close()


def run_result(db: Session, ext: models.ExternalFilm, film: dict, status: str, seconds: float) -> dict:
    g = db.query(models.FilmGuide).filter_by(external_film_id=ext.id).first()
    run = db.query(models.FilmAiRun).filter_by(external_film_id=ext.id).order_by(models.FilmAiRun.id.desc()).first()
    return {
        "film": {k: film.get(k) for k in ("tmdb_id", "title", "year", "director", "us_rating")},
        "status": status, "held_reason": g.held_reason if g else None, "tags": (g.tags if g else None) or [],
        "brief": g.brief if g else None, "guide": g.guide if g else None, "review": g.review if g else None,
        "steps": (run.steps if run else None) or [], "seconds": round(seconds, 1),
        "tokens_in": run.tokens_in if run else 0, "tokens_out": run.tokens_out if run else 0,
        "cost_usd": run.cost_usd if run else None, "error": run.error if run else None,
    }
