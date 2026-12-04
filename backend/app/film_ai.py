"""The switch for AI-started guides on outside films. The pipeline itself (research,
writing, review) is app/film_pipeline.py; the model calls are app/film_llm.py.

Controls, all server-side (settings and the database), never the client:
  * FILM_AI_ENABLED is the kill switch: false stops every call at once. Unset, it is
    on in development (with sample guides and no model) and off everywhere else.
  * A real model needs a key (ANTHROPIC_API_KEY, as Geme does). While a TMDB credential is set it
    also needs FILM_AI_ALLOW_WITH_TMDB (TMDB's terms need its written approval before
    its data reaches a model; film_llm.live_blocked). With neither, development writes
    clearly marked [Sample] guides and everywhere else the AI-started level is simply
    not offered.
  * FILM_AI_DAILY_CAP bounds the jobs visitors start each day (film_pipeline.runs_today).
"""

from __future__ import annotations

from sqlalchemy.orm import Session

from app import film_llm, models
from app.config import settings

KINDS = ("reflect", "practice")


def ai_enabled() -> bool:
    """The kill switch. Explicit FILM_AI_ENABLED wins; unset means on in
    development (so the whole flow can be tried) and off everywhere else."""
    if settings.FILM_AI_ENABLED is not None:
        return settings.FILM_AI_ENABLED
    return settings.ENV == "development"


def kill_switch_on() -> bool:
    return not ai_enabled()


def can_generate() -> bool:
    """Switched on, and something can answer: Claude, or sample answers in development."""
    return ai_enabled() and film_llm.get_llm() is not None


def lgn_covers_every_kind(db: Session, film_id: int) -> bool:
    """LGN has written both Reflect and Practice for this film. The AI-started guide
    goes away for a kind LGN has written, so for this film it could never be shown:
    don't write one (or pay for one)."""
    kinds = {
        kind
        for (kind,) in db.query(models.FilmPrompt.kind)
        .filter(models.FilmPrompt.external_film_id == film_id, models.FilmPrompt.source == "lgn")
        .distinct()
    }
    return set(KINDS) <= kinds
