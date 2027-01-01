import os
import tempfile

# Must be set before `app` is imported: settings are read once.
_db = os.path.join(tempfile.mkdtemp(), "test.db")
# A developer's own backend/.env (a key, a login switch, chosen models) must never reach a test: these
# override it, so no test can start a real model call.
os.environ.update(ENV="development", DATABASE_URL=f"sqlite:///{_db}", ADMIN_PASSWORD="pw",
                  TMDB_API_KEY="", TMDB_READ_ACCESS_TOKEN="", ANTHROPIC_API_KEY="", FILM_AI_ENABLED="false",
                  BEYOND_THE_SCREEN_ENABLED="true",
                  FILM_AI_USE_LOGIN="false", FILM_AI_MODEL="", FILM_AI_RESEARCH_MODEL="", FILM_AI_WRITING_MODEL="",
                  FILM_AI_REVIEW_MODEL="", FILM_AI_HEAVY_MODEL="", FILM_ALERT_EMAILS="", RESEND_API_KEY="")

import pytest
from fastapi.testclient import TestClient

from app import models, ratelimit
from app.config import settings
from app.database import Base, SessionLocal, engine
from app.main import app


@pytest.fixture(autouse=True)
def never_reach_the_real_anthropic(monkeypatch):
    """Whatever the settings say, a test can only talk to a fake server on this machine: a real client
    (a key, or the developer's `ant auth login`) would spend money, and a hung test would keep spending."""
    import anthropic

    def guarded(real):
        def make(*args, **kwargs):
            if not str(kwargs.get("base_url") or "").startswith("http://127.0.0.1"):
                raise AssertionError("a test tried to reach the real Anthropic API")
            return real(*args, **kwargs)

        return make

    monkeypatch.setattr(anthropic, "AsyncAnthropic", guarded(anthropic.AsyncAnthropic))
    monkeypatch.setattr(anthropic, "Anthropic", guarded(anthropic.Anthropic))


def clean_film_tables(db):
    """Film tables only (children before parents); the sample capsule stays."""
    for model in (models.FilmAiRun, models.FilmGuide, models.FilmAiPrompt, models.FilmFeedback, models.QuestionFeedback,
                  models.FilmPrompt, models.ExternalFilm):
        db.query(model).delete()
    db.query(models.SectionFeedback).filter(models.SectionFeedback.tmdb_id.isnot(None)).delete()  # another film's, not a story's
    db.query(models.FilmmakerRequest).filter(models.FilmmakerRequest.tmdb_id.isnot(None)).delete()
    # The sample story, back as it was: linked to no TMDB film, its guide on, no note of care.
    db.query(models.Capsule).update({"tmdb_id": None, "guide_off": False, "care_note_shown": False, "care_note": None})
    db.query(models.SiteSetting).delete()
    db.commit()


@pytest.fixture()
def client():
    with TestClient(app) as c:
        yield c
    # Film tables only; the sample capsule stays.
    db = SessionLocal()
    clean_film_tables(db)
    db.close()
    ratelimit.reset()
    settings.BEYOND_THE_SCREEN_ENABLED = True
    settings.FILM_AI_ENABLED = False
    settings.FILM_AI_MONTHLY_CAP = 1500


@pytest.fixture()
def db():
    # Tables exist once the app has started; a test that never starts it still needs them.
    Base.metadata.create_all(bind=engine)
    session = SessionLocal()
    yield session
    session.close()
    cleanup = SessionLocal()
    clean_film_tables(cleanup)
    cleanup.close()


@pytest.fixture()
def admin(client):
    token = client.post("/api/admin/login", json={"password": "pw"}).json()["token"]
    return {"Authorization": f"Bearer {token}"}
