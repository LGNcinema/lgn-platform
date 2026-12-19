"""The pipeline's three prompts as an editable, versioned setting (not code).

LGN edits the wording in the admin without a deploy. A version is never changed or
deleted: saving creates the next one and makes it the active one, and "go back" is
making an old one active again. Each guide records the versions that produced it,
and the pipeline fixes them at the start of a run, so an edit made while a film is
mid-run does not change that run.

Version 1 of each prompt is the doc's text (app/film_ai_prompts.py), inserted the
first time it is needed. When the seed wording is revised, a database that still runs
an unedited seed is brought forward: the new wording becomes its next version. A
prompt LGN has edited, or deliberately gone back from, is never touched.
"""

from __future__ import annotations

from typing import Optional

from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import models
from app.film_ai_prompts import PROMPT_SEEDS

NAMES = ("research", "writing", "review")
SEED_NOTE = (
    "From the doc: LGN Library: AI-Started Guides (v2), Dec 14, 2026. One change from the doc: the review files each "
    "issue under a check, and the code decides which checks stop a guide (a pass or fail of its own isn't read)."
)
SEED_NOTE_START = "From the doc:"  # how an unedited seed, of any revision, announces itself


def ensure_seeded(db: Session) -> None:
    """Make sure each prompt has an active version, and that an unedited seed is the current one."""
    changed = False
    for name in NAMES:
        seed = PROMPT_SEEDS[name]
        active = db.query(models.FilmAiPrompt).filter_by(name=name, active=True).first()
        if db.query(models.FilmAiPrompt.id).filter_by(name=name).first() is None:
            db.add(models.FilmAiPrompt(name=name, version=1, body=seed, note=SEED_NOTE, active=True))
            changed = True
        elif (
            active is not None
            and (active.note or "").startswith(SEED_NOTE_START)
            and active.body != seed
            and db.query(models.FilmAiPrompt.id).filter_by(name=name, body=seed).first() is None
        ):
            # An older, unedited seed is running and this wording has never been offered: bring it forward.
            last = db.query(func.max(models.FilmAiPrompt.version)).filter_by(name=name).scalar() or 0
            active.active = False
            db.add(models.FilmAiPrompt(name=name, version=last + 1, body=seed, note=SEED_NOTE, active=True))
            changed = True
    if changed:
        try:
            db.commit()
        except IntegrityError:  # two first uses raced on (name, version)
            db.rollback()


def get(db: Session, name: str, version: Optional[int] = None) -> models.FilmAiPrompt:
    """One version of a prompt, or the active one."""
    if name not in NAMES:
        raise ValueError(f"Unknown prompt {name!r}.")
    ensure_seeded(db)
    q = db.query(models.FilmAiPrompt).filter_by(name=name)
    row = q.filter_by(version=version).first() if version is not None else q.filter_by(active=True).first()
    if row is None:
        raise LookupError(f"No {name} prompt version {version}." if version is not None else f"No active {name} prompt.")
    return row


def active_versions(db: Session) -> dict:
    return {name: get(db, name).version for name in NAMES}


def versions(db: Session, name: str) -> list:
    ensure_seeded(db)
    return db.query(models.FilmAiPrompt).filter_by(name=name).order_by(models.FilmAiPrompt.version.desc()).all()


def save_version(db: Session, name: str, body: str, note: Optional[str] = None) -> models.FilmAiPrompt:
    """Add the next version and make it the active one. Saving the text that is
    already active changes nothing."""
    body = (body or "").strip()
    if not body:
        raise ValueError("A prompt can't be empty.")
    current = get(db, name)
    if current.body.strip() == body:
        return current
    last = db.query(func.max(models.FilmAiPrompt.version)).filter_by(name=name).scalar() or 0
    db.query(models.FilmAiPrompt).filter_by(name=name, active=True).update({"active": False})
    row = models.FilmAiPrompt(name=name, version=last + 1, body=body, note=(note or "").strip() or None, active=True)
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


def activate(db: Session, name: str, version: int) -> models.FilmAiPrompt:
    row = get(db, name, version)
    db.query(models.FilmAiPrompt).filter_by(name=name, active=True).update({"active": False})
    row.active = True
    db.commit()
    return row
