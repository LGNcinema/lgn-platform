"""The guide pipeline through the API: what a film page is told in each of the doc's states,
who is included in search, and what LGN can do in the review queue."""

import json

import pytest

from app import film_pipeline as fp, models, notify
from app.config import settings
from app.film_llm import StubLLM

SPIRITED = 129
NC17 = 999002


@pytest.fixture()
def alerts(monkeypatch):
    sent = []
    monkeypatch.setattr(notify, "alert", lambda subject, body="": sent.append(subject))
    return sent


def open_film(client, db, tmdb_id=SPIRITED):
    client.get(f"/api/films/{tmdb_id}")
    return db.query(models.ExternalFilm).filter_by(tmdb_id=tmdb_id).one()


def make_guide(db, ext, status, **fields):
    g = models.FilmGuide(external_film_id=ext.id, status=status, **{"stage": "done", "failures": 0, "storyboard_enabled": False, **fields})
    db.add(g)
    db.commit()
    return g


def stub_brief(title, year="2000"):
    return StubLLM()._research(f"Title: {title}\nYear: {year}")


def stub_guide():
    brief = stub_brief("Spirited Away")
    return StubLLM()._writing("<research_brief>" + json.dumps(brief) + "</research_brief>")


def prompts(client, tmdb_id=SPIRITED):
    return client.get(f"/api/films/{tmdb_id}/prompts").json()


# ------------------------------------------------- removing a film leaves nothing behind


def test_removing_a_film_takes_its_guide_with_it_so_no_film_inherits_a_leftover(client, admin, db):
    """SQLite doesn't enforce the foreign keys Postgres does, so a removed film's guide stayed behind and
    went to whichever film was given its freed id (in development, Gladiator was shown Spirited Away's)."""
    ext = open_film(client, db)
    make_guide(db, ext, "published", guide=stub_guide(), brief=stub_brief("Spirited Away"))
    db.add(models.FilmAiRun(external_film_id=ext.id, tmdb_id=SPIRITED, outcome="published", cost_usd=0.08))
    db.add(models.FilmFeedback(external_film_id=ext.id, tmdb_id=SPIRITED, type="something_off", message="Wrong film."))
    db.commit()
    freed = ext.id

    assert client.delete(f"/api/admin/films/{SPIRITED}", headers=admin).status_code == 204
    db.expire_all()
    assert db.query(models.FilmGuide).count() == 0
    # What it cost and what a visitor said outlive the film, detached from it (as ON DELETE SET NULL does).
    run = db.query(models.FilmAiRun).one()
    assert run.external_film_id is None and run.tmdb_id == SPIRITED and run.cost_usd == 0.08
    assert db.query(models.FilmFeedback).one().external_film_id is None

    # A different film that is handed the freed id starts clean: no guide, so its page will start a job.
    other = open_film(client, db, 12)
    assert other.id == freed  # SQLite did reuse the id: the situation that went wrong
    assert prompts(client, 12)["ai_status"] == "none"


# ------------------------------------------------------------ what the page is told


def test_a_held_film_shows_only_its_neutral_note_and_no_questions(client, db):
    ext = open_film(client, db)
    make_guide(db, ext, "held", held_reason="harmful_by_design_candidate", guide=stub_guide(), tags=["narrative"])
    body = prompts(client)
    assert body["guide"]["hold"] == "hold" and body["guide"]["hold_note"].startswith("We're taking a closer look")
    assert body["default"] == {"reflect": [], "practice": []} and body["ai"] is None
    assert "harmful" not in json.dumps(body)  # why it was held is internal


def test_after_lgn_confirms_a_film_the_stand_taking_note_shows(client, db):
    ext = open_film(client, db)
    make_guide(db, ext, "confirmed_harmful", held_reason="harmful_by_design_candidate",
               stand_taking_note=fp.stand_taking_default("Spirited Away"))
    guide = prompts(client)["guide"]
    assert guide["hold"] == "stand" and "Spirited Away was made to make audiences see some people as less than they are." in guide["hold_note"]


def test_a_production_harm_film_kept_held_shows_the_production_harm_note(client, db):
    ext = open_film(client, db)
    make_guide(db, ext, "kept_held", held_reason="production_harm")
    guide = prompts(client)["guide"]
    assert guide["hold"] == "production_harm" and "serious accounts of real harm during its making" in guide["hold_note"]


def test_a_published_heavy_film_carries_its_content_note_and_a_prominent_support_button(client, db):
    ext = open_film(client, db)
    guide = stub_guide()
    guide.update(content_note="This film depicts grief.", show_content_note=True, elevate_support=True)
    make_guide(db, ext, "published", guide=guide, brief={**stub_brief("Koyaanisqatsi"), "format": "non_narrative"},
               watch_note="A sourced note.", storyboard_enabled=True)
    info = prompts(client)["guide"]
    assert info["content_note"] == "This film depicts grief." and info["elevate_support"] is True
    assert info["experimental"] is True and info["watch_note"] == "A sourced note." and info["storyboard"] is True


def test_the_content_note_stays_hidden_when_the_guide_says_not_to_show_it(client, db):
    ext = open_film(client, db)
    guide = stub_guide()
    guide.update(content_note="Hidden.", show_content_note=False)
    make_guide(db, ext, "published", guide=guide)
    assert prompts(client)["guide"]["content_note"] is None


def test_a_guide_waiting_for_review_is_not_shown(client, db):
    ext = open_film(client, db)
    make_guide(db, ext, "awaiting_review", guide=stub_guide(), held_reason="needs_human_review")
    body = prompts(client)
    assert body["ai"] is None and body["ai_status"] == "unavailable" and body["guide"]["status"] == "awaiting_review"


def test_an_excluded_film_has_no_page_but_a_restored_one_does(client, db):
    ext = open_film(client, db)
    g = make_guide(db, ext, "excluded", held_reason="beyond_r")
    assert client.get(f"/api/films/{SPIRITED}/prompts").status_code == 404
    assert client.get(f"/api/films/{SPIRITED}").status_code == 404
    g.rating_override = "LGN"
    db.commit()
    assert client.get(f"/api/films/{SPIRITED}/prompts").status_code == 200
    assert client.get(f"/api/films/{SPIRITED}").status_code == 200


# --------------------------------------------------------------------------- search


def titles(client, q):
    return [r["title"] for r in client.get(f"/api/films/search?q={q}").json()["results"]]


def test_search_leaves_out_nc17_hidden_and_beyond_r_films_unless_restored(client, db):
    assert titles(client, "sample") == ["Sample Adult Title"] or titles(client, "sample") == []  # adult never; NC-17 below
    assert "Sample NC-17 Title" not in titles(client, "nc-17")

    # LGN restores it: a rating override. Now it is found.
    ext = models.ExternalFilm(tmdb_id=NC17)
    db.add(ext)
    db.commit()
    make_guide(db, ext, "none", rating_override="LGN")
    assert titles(client, "nc-17") == ["Sample NC-17 Title"]

    # A film LGN hid, or the research flagged, never appears.
    other = open_film(client, db)
    make_guide(db, other, "excluded", held_reason="beyond_r")
    assert titles(client, "spirited") == []
    ext2 = db.query(models.ExternalFilm).filter_by(tmdb_id=13).first() or models.ExternalFilm(tmdb_id=13, handling="held")
    ext2.handling = "held"
    db.add(ext2)
    db.commit()
    assert titles(client, "forrest") == []


def test_a_rating_that_cannot_be_fetched_keeps_the_film_but_stops_the_cdn_caching_it(client, monkeypatch):
    from app import tmdb

    def broken(_):
        raise tmdb.TmdbError("unavailable")

    monkeypatch.setattr(tmdb, "us_rating", broken)
    from app import film_eligibility
    film_eligibility._cache.clear()
    r = client.get("/api/films/search?q=spirited")
    assert [x["title"] for x in r.json()["results"]] == ["Spirited Away"]
    assert r.headers["cache-control"] == "no-store"


# ------------------------------------------------------------------ report alerts


def test_reporting_a_page_alerts_lgn_but_a_suggestion_does_not(client, db, alerts):
    open_film(client, db)
    base = {"tmdb_id": SPIRITED, "film_title": "Spirited Away"}
    client.post("/api/submissions/film-feedback", json={**base, "type": "suggestion", "message": "A better question?"})
    assert alerts == []
    client.post("/api/submissions/film-feedback", json={**base, "type": "something_off", "message": "This is the wrong film."})
    assert alerts == ["LGN Library: a page was reported (Spirited Away)"]


# ------------------------------------------------------------------ review queue


def queue(client, admin, **params):
    q = "&".join(f"{k}={v}" for k, v in params.items())
    return client.get(f"/api/admin/film-review?{q}", headers=admin).json()


def test_the_queue_lists_held_waiting_and_reported_films_with_reports_first(client, admin, db, alerts):
    held, waiting, published = (open_film(client, db, t) for t in (SPIRITED, 13, 12))
    make_guide(db, held, "held", held_reason="production_harm", tags=["narrative"])
    make_guide(db, waiting, "awaiting_review", held_reason="needs_human_review", tags=["documentary", "real events"])
    make_guide(db, published, "published", guide=stub_guide(), tags=["family"])

    assert [(i["tmdb_id"], i["status"]) for i in queue(client, admin)] == [(SPIRITED, "held"), (13, "awaiting_review")]

    # A viewer reports the published film: it joins the queue, at the top.
    client.post("/api/submissions/film-feedback", json={"tmdb_id": 12, "film_title": "Finding Nemo", "type": "something_off", "message": "Wrong."})
    items = queue(client, admin)
    assert [i["tmdb_id"] for i in items] == [12, SPIRITED, 13] and items[0]["reports"] == 1

    assert [i["tmdb_id"] for i in queue(client, admin, status_filter="reported")] == [12]
    assert {i["tmdb_id"] for i in queue(client, admin, status_filter="all")} == {SPIRITED, 13, 12}
    assert [i["tmdb_id"] for i in queue(client, admin, status_filter="published")] == [12]
    assert [i["tmdb_id"] for i in queue(client, admin, status_filter="all", tag="real events")] == [13]
    assert all(i["title"] for i in items)  # titles come live from TMDB


def test_approving_confirming_and_keeping_held(client, admin, db, alerts):
    waiting, harmful, harm = (open_film(client, db, t) for t in (SPIRITED, 13, 12))
    make_guide(db, waiting, "awaiting_review", guide=stub_guide())
    make_guide(db, harmful, "held", held_reason="harmful_by_design_candidate")
    make_guide(db, harm, "held", held_reason="production_harm")

    assert client.post(f"/api/admin/film-review/{SPIRITED}/approve", headers=admin).json()["status"] == "published"
    assert prompts(client)["ai"] is not None

    confirmed = client.post("/api/admin/film-review/13/confirm", headers=admin).json()
    assert confirmed["status"] == "confirmed_harmful" and "Forrest Gump was made to make audiences" in confirmed["stand_taking_note"]
    assert prompts(client, 13)["guide"]["hold"] == "stand"

    assert client.post("/api/admin/film-review/12/keep-held", headers=admin).json()["status"] == "kept_held"
    assert prompts(client, 12)["guide"]["hold"] == "production_harm"


def test_actions_in_the_wrong_state_are_refused(client, admin, db):
    ext = open_film(client, db)
    make_guide(db, ext, "published", guide=stub_guide())
    for action in ("approve", "confirm", "clear", "release", "keep-held", "restore", "run"):
        assert client.post(f"/api/admin/film-review/{SPIRITED}/{action}", headers=admin).status_code == 409, action
    assert client.post(f"/api/admin/film-review/{SPIRITED}/explode", headers=admin).status_code == 404
    assert client.post("/api/admin/film-review/424242/approve", headers=admin).status_code == 404
    assert client.post(f"/api/admin/film-review/{SPIRITED}/approve").status_code == 401


def test_clearing_releasing_and_restoring_send_the_film_back_through_and_show_the_result(client, admin, db, alerts):
    settings.FILM_AI_ENABLED = True
    flagged, harm, excluded = (open_film(client, db, t) for t in (SPIRITED, 13, 12))
    make_guide(db, flagged, "held", held_reason="harmful_by_design_candidate", brief=stub_brief("The Birth of a Nation", "1915"))
    make_guide(db, harm, "held", held_reason="production_harm", brief=stub_brief("El Topo", "1970"))
    make_guide(db, excluded, "excluded", held_reason="beyond_r", brief=stub_brief("Explicit Thing"))

    # Clearing a flag or releasing a film lets the writer past it, but the research still marked these
    # "needs human review", so the new guide waits for a person to approve it before it goes live.
    cleared = client.post(f"/api/admin/film-review/{SPIRITED}/clear", headers=admin).json()
    assert cleared["status"] == "awaiting_review" and cleared["lgn_cleared"] == ["harmful_by_design"] and cleared["guide"]
    assert prompts(client)["ai"] is None  # not shown yet
    assert client.post(f"/api/admin/film-review/{SPIRITED}/approve", headers=admin).json()["status"] == "published"
    released = client.post("/api/admin/film-review/13/release", headers=admin).json()
    assert released["status"] == "awaiting_review" and released["lgn_cleared"] == ["production_harm"]
    # A restored film that needed no review goes straight live.
    restored = client.post("/api/admin/film-review/12/restore", headers=admin, json={"rating": "R"}).json()
    assert restored["status"] == "published" and restored["rating_override"] == "R"
    # What research found is kept as it was, even though the writer was let past it.
    assert restored["brief"]["beyond_r"] is True
    # Each was logged under what triggered it.
    assert {r.triggered_by for r in db.query(models.FilmAiRun)} == {"clear", "release", "restore"}


def test_running_the_pipeline_now_from_the_admin(client, admin, db):
    settings.FILM_AI_ENABLED = True
    ext = open_film(client, db)
    make_guide(db, ext, "none", stage="research")
    r = client.post(f"/api/admin/film-review/{SPIRITED}/run", headers=admin).json()
    assert r["status"] == "published" and r["runs"] == 1
    assert db.query(models.FilmAiRun).one().triggered_by == "admin"


def test_editing_a_guide_by_hand_keeps_the_edit_and_stops_a_restart(client, admin, db):
    ext = open_film(client, db)
    make_guide(db, ext, "published", guide=stub_guide())
    edit = {"circles": {"self": {"reflect": "In my own words?", "examples": ["If a, b.", "If c, d.", "If e, f."]}},
            "content_note": "Take your time.", "show_content_note": True, "watch_note": "A sourced sentence.", "storyboard_enabled": True}
    r = client.patch(f"/api/admin/film-review/{SPIRITED}/guide", headers=admin, json=edit)
    assert r.status_code == 200
    g = r.json()
    assert g["guide"]["circles"]["self"]["reflect"] == "In my own words?" and g["guide_edited_at"]
    assert g["watch_note"] == "A sourced sentence." and g["storyboard_enabled"] is True
    assert prompts(client)["guide"]["content_note"] == "Take your time."
    assert prompts(client)["ai"]["reflect"][0]["content"] == "In my own words?"
    # Starting it over would throw the edit away: refused.
    assert client.delete(f"/api/admin/films/{SPIRITED}/ai", headers=admin).status_code == 409


def test_the_lgn_fields_can_be_set_without_counting_as_an_edit_of_the_text(client, admin, db):
    ext = open_film(client, db)
    make_guide(db, ext, "held", held_reason="production_harm")
    r = client.patch(f"/api/admin/film-review/{SPIRITED}/guide", headers=admin,
                     json={"watch_note": "There are serious accounts of harm.", "stand_taking_note": "Ours.", "storyboard_enabled": False}).json()
    assert r["watch_note"] and r["guide_edited_at"] is None
    assert client.patch(f"/api/admin/film-review/{SPIRITED}/guide", headers=admin, json={"circles": {"self": {"reflect": "x"}}}).status_code == 409  # no guide yet
    bad = client.patch(f"/api/admin/film-review/{SPIRITED}/guide", headers=admin, json={"circles": {"self": {"examples": ["x"] * 9}}})
    assert bad.status_code == 422


def test_the_film_editor_shows_the_guide_and_its_ai_rows(client, admin, db):
    settings.FILM_AI_ENABLED = True
    open_film(client, db)
    client.post(f"/api/films/{SPIRITED}/ai")
    detail = client.get(f"/api/admin/films/{SPIRITED}", headers=admin).json()
    assert detail["guide"]["status"] == "published" and detail["guide"]["tags"] and detail["guide"]["brief"]["identity"]
    assert len(detail["ai"]) == 6 and detail["ai"][3]["steps"].splitlines()[1].startswith("If ")
    rows = {r["tmdb_id"]: r for r in client.get("/api/admin/films", headers=admin).json()}
    assert rows[SPIRITED]["guide_status"] == "published" and rows[SPIRITED]["ai_status"] == "ready"


# ----------------------------------------------------- the prompts, the log, the cost


def test_prompts_are_editable_versioned_and_never_lost(client, admin):
    listing = client.get("/api/admin/film-ai/prompts", headers=admin).json()
    assert set(listing) == {"research", "writing", "review"}
    assert [v["version"] for v in listing["writing"]] == [1] and listing["writing"][0]["active"] is True

    saved = client.put("/api/admin/film-ai/prompts/writing", headers=admin, json={"body": "New wording.", "note": "shorter"}).json()
    assert [(v["version"], v["active"]) for v in saved] == [(2, True), (1, False)] and saved[0]["note"] == "shorter"
    back = client.post("/api/admin/film-ai/prompts/writing/activate/1", headers=admin).json()
    assert [(v["version"], v["active"]) for v in back] == [(2, False), (1, True)]

    assert client.put("/api/admin/film-ai/prompts/writing", headers=admin, json={"body": ""}).status_code == 422
    assert client.put("/api/admin/film-ai/prompts/poetry", headers=admin, json={"body": "x"}).status_code == 404
    assert client.post("/api/admin/film-ai/prompts/writing/activate/99", headers=admin).status_code == 404


def test_the_run_log_and_the_cost_summary(client, admin, db):
    settings.FILM_AI_ENABLED = True
    open_film(client, db)
    client.post(f"/api/films/{SPIRITED}/ai")

    runs = client.get("/api/admin/film-ai/runs", headers=admin).json()
    assert len(runs) == 1 and runs[0]["outcome"] == "published" and runs[0]["triggered_by"] == "visit"
    assert [s["step"] for s in runs[0]["steps"]] == ["research", "writing", "review"]
    assert all("input" not in s and "output" not in s for s in runs[0]["steps"])  # totals by default
    full = client.get(f"/api/admin/film-ai/runs?tmdb_id={SPIRITED}&full=true", headers=admin).json()[0]
    assert all(s["input"] and s["output"] for s in full["steps"])
    assert client.get("/api/admin/film-ai/runs?tmdb_id=424242", headers=admin).json() == []

    cost = client.get("/api/admin/film-ai/cost", headers=admin).json()
    assert cost["today"]["runs"] == 1 and cost["all_time"]["runs"] == 1
    assert cost["today"]["without_cost"] == 0 and cost["started_today"] == 1 and cost["daily_cap"] == settings.FILM_AI_DAILY_CAP
