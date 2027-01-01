"""Which model, and how hard it works (effort), runs each step of the guide pipeline.

Five slots: research, writing and review, and writing and review again for a heavy film (one whose weight
research rated significant or heavy, that it tagged horror, or that argues one side of a question people
disagree on), where a stronger model catches what a small one misses. Research needs no such split: it
gathers, it doesn't judge.

What LGN picks in the admin (Prompts and cost) is kept in site_settings, one row for all five, so each
database has its own and a choice takes effect with no deploy. A slot nothing was picked for uses the
server's default: the FILM_AI_*_MODEL settings (film_llm.model_for) and DEFAULT_EFFORT here.
"""

from __future__ import annotations

import json
from typing import Optional

from sqlalchemy.orm import Session

from app import models
from app.config import settings
from app.film_llm import EFFORTS, model_for

KEY = "film_ai_models"
SLOTS = ("research", "writing", "review", "heavy_writing", "heavy_review")
# The effort a slot runs at when the admin hasn't chosen one. None: the model's own default.
DEFAULT_EFFORT: dict = {}


def uses_heavy_models(brief: Optional[dict]) -> bool:
    """A film whose guide goes to the heavy-film models: weight significant or heavy (what also shows the
    heavy-film note), tagged horror, or one whose `argument` research filled in (the film argues one side of a
    question reasonable people disagree on, so common ground is hard to keep). Not the "contested" tag: research
    gives it to any film that drew controversy, a dated portrayal or a divided reception, which needs no
    stronger model."""
    b = brief or {}
    tags = b.get("tags") if isinstance(b.get("tags"), dict) else {}
    argument = b.get("argument")
    return (b.get("weight") in ("significant", "heavy") or bool(tags.get("horror"))
            or (isinstance(argument, str) and bool(argument.strip())))


def _kind(step: str) -> str:
    return {"rewrite": "writing", "review2": "review"}.get(step, step)


def saved(db: Session) -> dict:
    """What the admin picked, slot by slot ({} for none). A value that can't be read counts as none."""
    row = db.query(models.SiteSetting).filter(models.SiteSetting.key == KEY).first()
    try:
        data = json.loads(row.value) if row else {}
    except ValueError:
        return {}
    return {s: data[s] for s in SLOTS if isinstance(data.get(s), dict)} if isinstance(data, dict) else {}


def _resolve(picks: dict, kind: str, heavy: bool) -> tuple:
    """(model, effort). An ordinary slot: the admin's pick, else the server's default. A heavy slot: the
    admin's heavy pick, else the server's FILM_AI_HEAVY_MODEL, else whatever the ordinary slot runs on, so a
    writer chosen in the admin writes heavy films too until a heavy writer is chosen."""
    own = picks.get(kind) or {}
    model = own.get("model") or model_for(kind)
    effort = own.get("effort") or DEFAULT_EFFORT.get(kind)
    if heavy and kind in ("writing", "review"):
        slot = f"heavy_{kind}"
        heavy_pick = picks.get(slot) or {}
        model = heavy_pick.get("model") or settings.FILM_AI_HEAVY_MODEL or model
        effort = heavy_pick.get("effort") or DEFAULT_EFFORT.get(slot) or effort
    return model, (effort if effort in EFFORTS else None)


def choose(db: Session, step: str, heavy: bool = False) -> tuple:
    """(model, effort) for one pipeline call."""
    return _resolve(saved(db), _kind(step), heavy)


def save(db: Session, picks: dict) -> None:
    """Replace the admin's picks. A slot left out, or with no model and no effort, goes back to its default."""
    clean = {}
    for slot in SLOTS:
        p = picks.get(slot) or {}
        model = (p.get("model") or "").strip()
        effort = p.get("effort") or None
        if effort is not None and effort not in EFFORTS:
            raise ValueError(f"Unknown effort {effort!r} for {slot}: use one of {', '.join(EFFORTS)}, or leave it empty.")
        if model or effort:
            clean[slot] = {"model": model, "effort": effort}
    row = db.query(models.SiteSetting).filter(models.SiteSetting.key == KEY).first()
    if not clean:
        if row:
            db.delete(row)
    elif row:
        row.value = json.dumps(clean)
    else:
        db.add(models.SiteSetting(key=KEY, value=json.dumps(clean)))
    db.commit()


def summary(db: Session) -> dict:
    """Each slot: what the admin picked, the server's default, and what a call uses now."""
    picks = saved(db)
    out = {}
    for slot in SLOTS:
        kind, heavy = slot.removeprefix("heavy_"), slot.startswith("heavy_")
        d_model, d_effort = _resolve({}, kind, heavy)
        model, effort = _resolve(picks, kind, heavy)
        out[slot] = {"picked": picks.get(slot), "default": {"model": d_model, "effort": d_effort}, "model": model, "effort": effort}
    return out
