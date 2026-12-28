"""The guide pipeline through the API: what a film page is told in each of the doc's states (v2),
who is included in search, and what LGN can do in the review queue."""

import json
from datetime import datetime, timedelta

import pytest

from app import film_pipeline as fp, models, notify
from app.config import settings
from app.film_llm import StubLLM

SPIRITED = 129
NC17 = 999002


@pytest.fixture()
def alerts(monkeypatch):
    sent = []
    monkeypatch.setattr(notify, "alert", lambda subject, body="": sent.append((subject, body)))
    return sent


@pytest.fixture()
def notes(monkeypatch):
    sent = []
    monkeypatch.setattr(notify, "note", lambda subject, body="": sent.append((subject, body)))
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
    """A brief as the pipeline saves it: the sample's answer, read the way the pipeline reads it."""
    return fp.parse_brief(json.dumps(StubLLM()._research(f"Title: {title}\nYear: {year}")))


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
    assert prompts(client, 12)["guide"]["status"] == "none"


# ------------------------------------------------------------ what the page is told


def test_a_held_film_shows_only_its_neutral_note_and_no_questions(client, db):
    ext = open_film(client, db)
    make_guide(db, ext, "held", held_reason="harmful_by_design", guide=stub_guide(), tags=["narrative"])
    body = prompts(client)
    assert body["guide"]["hold"] == "hold" and body["guide"]["hold_note"].startswith("We're taking a closer look")
    assert "write down what the film stirred in you" in body["guide"]["hold_note"]
    assert body["default"] == {"reflect": [], "practice": []} and body["ai"] is None
    assert "harmful" not in json.dumps(body)  # why it was held is internal
    assert body["guide"]["heavy"] is False and body["guide"]["storyboard"] is False  # no heavy-film note, no Storyboard


def test_after_lgn_confirms_a_film_the_stand_taking_note_shows(client, db):
    ext = open_film(client, db)
    make_guide(db, ext, "confirmed_harmful", held_reason="harmful_by_design",
               stand_taking_note=fp.stand_taking_default("Spirited Away"))
    guide = prompts(client)["guide"]
    assert guide["hold"] == "stand" and "Spirited Away was made to make audiences see some people as less than they are." in guide["hold_note"]


@pytest.mark.parametrize("weight, heavy", [("none", False), ("mild", False), ("significant", True), ("heavy", True)])
def test_a_film_is_heavy_when_research_rated_its_weight_significant_or_heavy(client, db, weight, heavy):
    ext = open_film(client, db)
    make_guide(db, ext, "published", guide=stub_guide(), brief={**stub_brief("Spirited Away"), "weight": weight})
    info = prompts(client)["guide"]
    assert info["heavy"] is heavy
    # The page is told only that it is heavy: never why, never a note of its own, never a tag.
    assert set(info) == {"status", "building", "hold", "hold_note", "heavy", "not_enough_info", "experimental", "watch_note", "storyboard"}


def test_a_film_without_a_story_gets_the_experimental_films_line_and_its_flags(client, db):
    ext = open_film(client, db)
    make_guide(db, ext, "published", guide=stub_guide(), brief={**stub_brief("Koyaanisqatsi"), "format": "non_narrative"},
               watch_note="A sourced note.", storyboard_enabled=True)
    info = prompts(client)["guide"]
    assert info["experimental"] is True and info["watch_note"] == "A sourced note." and info["storyboard"] is True


def test_a_film_on_universal_for_want_of_a_guide_says_so_and_a_failed_draft_is_not_shown(client, db):
    ext = open_film(client, db)
    make_guide(db, ext, "universal_only", guide=stub_guide(), held_reason="failed_review", brief=stub_brief("Spirited Away"))
    body = prompts(client)
    assert body["ai"] is None
    assert body["guide"]["status"] == "universal_only" and body["guide"]["not_enough_info"] is True


def test_ai_off_hides_the_ai_level_without_a_message_and_keeps_lgns_own_guide(client, admin, db):
    ext = open_film(client, db)
    make_guide(db, ext, "universal_only", held_reason="insufficient_research", brief=stub_brief("Spirited Away"))
    client.patch(f"/api/admin/films/{SPIRITED}", headers=admin, json={"handling": "ai_off"})
    body = prompts(client)
    assert body["handling"] == "ai_off" and body["guide"]["not_enough_info"] is False  # no message
    assert client.get(f"/api/films/{SPIRITED}").json()["handling"] == "ai_off"
    client.put(f"/api/admin/films/{SPIRITED}/prompts/reflect", headers=admin,
               json={"items": [{"dimension": "self", "content": "LGN's own question?"}]})
    after = prompts(client)
    assert after["default_sources"]["reflect"] == "lgn" and after["default"]["reflect"][0]["content"] == "LGN's own question?"
    # With the AI off the published guide isn't offered either, and the old value is gone.
    db.query(models.FilmGuide).update({"status": "published", "guide": stub_guide()})
    db.commit()
    assert prompts(client)["ai"] is None
    assert client.patch(f"/api/admin/films/{SPIRITED}", headers=admin, json={"handling": "universal_only"}).status_code == 422
    assert client.patch(f"/api/admin/films/{SPIRITED}", headers=admin, json={"handling": "held"}).status_code == 422


def test_an_excluded_film_says_so_and_a_restored_one_has_a_page(client, db):
    ext = open_film(client, db)
    g = make_guide(db, ext, "excluded", held_reason="beyond_r")
    for url in (f"/api/films/{SPIRITED}/prompts", f"/api/films/{SPIRITED}"):
        r = client.get(url)
        assert r.status_code == 404 and r.json()["detail"] == "excluded"  # the page shows "This film isn't in our Library"
    assert client.get("/api/films/42424242").json()["detail"] != "excluded"  # a film that isn't there is another answer
    g.rating_override = "LGN"
    db.commit()
    assert client.get(f"/api/films/{SPIRITED}/prompts").status_code == 200
    assert client.get(f"/api/films/{SPIRITED}").status_code == 200


# --------------------------------------------------------------------------- search


def titles(client, q):
    return [r["title"] for r in client.get(f"/api/films/search?q={q}").json()["results"]]


def test_search_leaves_out_nc17_and_excluded_films_unless_restored(client, db):
    assert titles(client, "sample") == ["Sample Adult Title"] or titles(client, "sample") == []  # adult never; NC-17 below
    assert "Sample NC-17 Title" not in titles(client, "nc-17")

    # LGN restores it: a rating override. Now it is found.
    ext = models.ExternalFilm(tmdb_id=NC17)
    db.add(ext)
    db.commit()
    make_guide(db, ext, "none", rating_override="LGN")
    assert titles(client, "nc-17") == ["Sample NC-17 Title"]

    # A film the research flagged beyond R, or LGN excluded, never appears.
    other = open_film(client, db)
    make_guide(db, other, "excluded", held_reason="beyond_r")
    assert titles(client, "spirited") == []
    forrest = open_film(client, db, 13)
    assert titles(client, "forrest") == ["Forrest Gump"]
    fp.exclude(db, fp.get_or_create_guide(db, forrest))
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


# ------------------------------------- a guide being built, for the page's progress element


def make_run(db, ext, seconds_ago=0.0, took=None, outcome="published"):
    """A generation's log row: started `seconds_ago`, and (when `took` is given) finished that much later."""
    started = datetime.utcnow() - timedelta(seconds=seconds_ago)
    run = models.FilmAiRun(external_film_id=ext.id, tmdb_id=ext.tmdb_id, triggered_by="visit", started_at=started, steps=[])
    if took is not None:
        run.finished_at, run.outcome = started + timedelta(seconds=took), outcome
    db.add(run)
    db.commit()
    return run


@pytest.mark.parametrize("stage, shown", [
    ("research", "research"), ("writing", "writing"), ("rewrite", "writing"), ("review", "review"), ("review2", "review"),
])
def test_a_guide_being_built_tells_the_page_its_step_and_how_long_it_has_been_going(client, db, stage, shown):
    ext = open_film(client, db)
    make_guide(db, ext, "generating", stage=stage, run_id=make_run(db, ext, seconds_ago=40).id)
    body = prompts(client)
    assert body["guide"]["status"] == "generating"
    building = body["guide"]["building"]
    assert building["stage"] == shown  # three steps: a rewrite is writing again, the second review is review again
    assert 40 <= building["elapsed_seconds"] <= 45 and building["estimate_seconds"] == 120


def test_a_guide_waiting_to_be_retried_still_counts_as_being_built(client, db):
    ext = open_film(client, db)
    make_guide(db, ext, "failed", stage="writing", failures=1)
    building = prompts(client)["guide"]["building"]
    assert building["stage"] == "writing" and building["elapsed_seconds"] == 0  # no log row to time it by


@pytest.mark.parametrize("status", ["none", "published", "universal_only", "held", "confirmed_harmful"])
def test_only_a_guide_still_being_written_has_a_building_block(client, db, status):
    ext = open_film(client, db)
    make_guide(db, ext, status, held_reason="harmful_by_design" if "held" in status or "harmful" in status else None)
    assert prompts(client)["guide"]["building"] is None


@pytest.mark.parametrize("took, expected", [
    ([100, 100, 100, 100], 100),         # steady
    ([60, 80, 100, 100, 600], 100),      # one slow run doesn't move the middle one
    ([5, 8, 9], 45),                     # never shorter than the floor
    ([1500, 1600, 1700], 420),           # nor longer than the ceiling
    ([100, 100], 120),                   # too few to learn from: the default
    ([], 120),
])
def test_the_estimate_is_how_long_the_recent_guides_took(client, db, took, expected):
    ext = open_film(client, db)
    for seconds in took:
        make_run(db, ext, seconds_ago=5000, took=seconds)
    make_guide(db, ext, "generating", stage="research", run_id=make_run(db, ext, seconds_ago=5).id)
    assert prompts(client)["guide"]["building"]["estimate_seconds"] == expected


def test_films_that_stopped_early_do_not_shorten_the_estimate(client, db):
    ext = open_film(client, db)
    for outcome in ("held", "universal_only", "excluded", "held", "universal_only"):
        make_run(db, ext, seconds_ago=5000, took=10, outcome=outcome)  # stopped without a whole guide
    make_guide(db, ext, "generating", stage="research", run_id=make_run(db, ext, seconds_ago=5).id)
    assert prompts(client)["guide"]["building"]["estimate_seconds"] == 120


def test_a_job_handed_over_at_its_budget_is_carried_on_by_the_next_ask(client, db, monkeypatch):
    """The page keeps asking while a guide is built. A request that has used its time budget stops between steps and
    frees the film, so the very next ask carries on instead of being told "someone is on it"."""
    settings.FILM_AI_ENABLED = True
    monkeypatch.setitem(fp.start_or_resume.__kwdefaults__, "budget", 0)  # every ask does one step
    open_film(client, db)
    replies = [client.post(f"/api/films/{SPIRITED}/ai").json() for _ in range(3)]
    assert [r["status"] for r in replies] == ["generating", "generating", "published"]  # research, writing, review
    assert db.query(models.FilmAiRun).count() == 1  # one job, carried on


# ------------------------------------------------------- the emails: a report, and "Improve this"


def test_reporting_a_page_alerts_lgn_with_the_film_the_page_and_the_reason_but_cant_find_it_does_not(client, db, alerts):
    open_film(client, db)
    base = {"tmdb_id": SPIRITED, "film_title": "Spirited Away"}
    client.post("/api/submissions/film-feedback", json={"type": "not_found", "film_title": "An obscure short"})
    assert alerts == []
    client.post("/api/submissions/film-feedback", headers={"referer": "https://example.org/?view=film&tmdb=129"},
                json={**base, "type": "something_off", "message": "This is the wrong film."})
    (subject, body), = alerts
    assert subject == "LGN Library: a page was reported (Spirited Away)"
    assert "Spirited Away, TMDB 129" in body and "https://example.org/?view=film&tmdb=129" in body
    assert "What's wrong: This is the wrong film." in body and "The page stays as it is" in body


def test_a_report_may_come_with_no_reason(client, db, alerts):
    """The Report window's one field is optional (the doc): a tap and Send is a report, and the email says no reason was given."""
    open_film(client, db)
    client.post("/api/submissions/film-feedback", json={"tmdb_id": SPIRITED, "film_title": "Spirited Away", "type": "something_off", "message": "x"})
    assert "What's wrong: x" in alerts[0][1]
    bare = client.post("/api/submissions/film-feedback", json={"tmdb_id": SPIRITED, "film_title": "Spirited Away", "type": "something_off"})
    assert bare.status_code == 201 and len(alerts) == 2 and "What's wrong: (no reason given)" in alerts[1][1]
    # It must still say which page it is about.
    assert client.post("/api/submissions/film-feedback", json={"type": "something_off"}).status_code == 422


def test_improve_this_is_emailed_to_lgn_without_an_alert(client, db, alerts, notes):
    open_film(client, db)
    question = {"tmdb_id": SPIRITED, "film_title": "Spirited Away", "section": "reflect", "dimension": "self", "version": "ai",
                "question": "What stayed with you?", "reasons": ["generic"], "suggestion": "Who did you miss while watching?"}
    assert client.post("/api/submissions/question-feedback", json=question).status_code == 201
    section = {"tmdb_id": SPIRITED, "film_title": "Spirited Away", "section": "intention", "message": "He said it began with a friend's daughter.",
               "source": "An interview", "email": "fan@example.com"}
    assert client.post("/api/submissions/section-feedback", json=section).status_code == 201
    assert alerts == []  # nothing here is an alert
    (q_subject, q_body), (s_subject, s_body) = notes
    assert "improve a reflect" in q_subject and "Spirited Away" in q_subject
    assert "What stayed with you?" in q_body and "Who did you miss while watching?" in q_body and "generic" in q_body
    assert "Behind the film" in s_subject and "He said it began" in s_body and "fan@example.com" in s_body and "An interview" in s_body


# ------------------------------------------------------------------ review queue


def queue(client, admin, **params):
    q = "&".join(f"{k}={v}" for k, v in params.items())
    return client.get(f"/api/admin/film-review?{q}", headers=admin).json()


def test_the_queue_lists_held_failed_review_and_excluded_films_and_those_with_reports_first(client, admin, db, alerts):
    held, failed, excluded, thin, published = (open_film(client, db, t) for t in (SPIRITED, 13, 12, 278, 603))
    make_guide(db, held, "held", held_reason="harmful_by_design", tags=["narrative"])
    make_guide(db, failed, "universal_only", held_reason="failed_review", guide=stub_guide(), tags=["documentary", "real events"])
    make_guide(db, excluded, "excluded", held_reason="beyond_r")
    make_guide(db, thin, "universal_only", held_reason="insufficient_research")  # not enough to go on: not a list of its own
    make_guide(db, published, "published", guide=stub_guide(), tags=["family"])

    assert [(i["tmdb_id"], i["status"]) for i in queue(client, admin)] == [(SPIRITED, "held"), (13, "universal_only"), (12, "excluded")]

    # A viewer reports the published film: it joins the queue, at the top.
    client.post("/api/submissions/film-feedback", json={"tmdb_id": 603, "film_title": "The Matrix", "type": "something_off", "message": "Wrong."})
    items = queue(client, admin)
    assert [i["tmdb_id"] for i in items] == [603, SPIRITED, 13, 12] and items[0]["reports"] == 1

    assert [i["tmdb_id"] for i in queue(client, admin, status_filter="reported")] == [603]
    assert {i["tmdb_id"] for i in queue(client, admin, status_filter="all")} == {SPIRITED, 13, 12, 278, 603}
    assert [i["tmdb_id"] for i in queue(client, admin, status_filter="published")] == [603]
    assert {i["tmdb_id"] for i in queue(client, admin, status_filter="universal_only")} == {13, 278}  # both kinds, by filter
    assert [i["tmdb_id"] for i in queue(client, admin, status_filter="all", tag="real events")] == [13]
    assert all(i["title"] for i in items)  # titles come live from TMDB


def test_publishing_and_confirming(client, admin, db, alerts):
    failed, harmful = (open_film(client, db, t) for t in (SPIRITED, 13))
    make_guide(db, failed, "universal_only", held_reason="failed_review", guide=stub_guide())
    make_guide(db, harmful, "held", held_reason="harmful_by_design")

    assert prompts(client)["ai"] is None  # a guide that failed review isn't shown
    assert client.post(f"/api/admin/film-review/{SPIRITED}/publish", headers=admin).json()["status"] == "published"
    assert prompts(client)["ai"] is not None

    confirmed = client.post("/api/admin/film-review/13/confirm", headers=admin).json()
    assert confirmed["status"] == "confirmed_harmful" and "Forrest Gump was made to make audiences" in confirmed["stand_taking_note"]
    assert prompts(client, 13)["guide"]["hold"] == "stand"


def test_actions_in_the_wrong_state_are_refused(client, admin, db):
    ext = open_film(client, db)
    make_guide(db, ext, "published", guide=stub_guide())
    for action in ("publish", "confirm", "clear", "restore", "run"):
        assert client.post(f"/api/admin/film-review/{SPIRITED}/{action}", headers=admin).status_code == 409, action
    assert client.post(f"/api/admin/film-review/{SPIRITED}/explode", headers=admin).status_code == 404
    assert client.post("/api/admin/film-review/424242/publish", headers=admin).status_code == 404
    assert client.post(f"/api/admin/film-review/{SPIRITED}/publish").status_code == 401
    assert "approve" not in __import__("app.films_api", fromlist=["x"]).REVIEW_ACTIONS  # v1's word for it is gone


def test_lgn_can_exclude_a_film_even_one_never_opened_and_restore_it(client, admin, db):
    assert client.post(f"/api/admin/film-review/{SPIRITED}/exclude", headers=admin).status_code == 404  # no such film in the admin yet
    client.post("/api/admin/films", headers=admin, json={"tmdb_id": SPIRITED})  # LGN adds it: no guide row yet
    assert db.query(models.FilmGuide).count() == 0
    r = client.post(f"/api/admin/film-review/{SPIRITED}/exclude", headers=admin).json()
    assert r["status"] == "excluded" and r["held_reason"] == "lgn"
    assert client.get(f"/api/films/{SPIRITED}").json()["detail"] == "excluded" and titles(client, "spirited") == []
    assert client.post(f"/api/admin/film-review/{SPIRITED}/exclude", headers=admin).status_code == 409  # already out


def test_clearing_and_restoring_send_the_film_back_through_and_show_the_result(client, admin, db, alerts):
    settings.FILM_AI_ENABLED = True
    flagged, excluded = (open_film(client, db, t) for t in (SPIRITED, 12))
    make_guide(db, flagged, "held", held_reason="harmful_by_design", brief=stub_brief("The Birth of a Nation", "1915"))
    make_guide(db, excluded, "excluded", held_reason="beyond_r", brief=stub_brief("Explicit Thing"))

    # Clearing a flag lets the writer past it, and the film goes live like any other: nothing waits for a person.
    cleared = client.post(f"/api/admin/film-review/{SPIRITED}/clear", headers=admin).json()
    assert cleared["status"] == "published" and cleared["lgn_cleared"] == ["harmful_by_design"] and cleared["guide"]
    assert prompts(client)["ai"] is not None
    restored = client.post("/api/admin/film-review/12/restore", headers=admin, json={"rating": "R"}).json()
    assert restored["status"] == "published" and restored["rating_override"] == "R"
    # What research found is kept as it was, even though the writer was let past it.
    assert restored["brief"]["beyond_r"] is True and cleared["brief"]["harmful_by_design"] is True
    # Each was logged under what triggered it.
    assert {r.triggered_by for r in db.query(models.FilmAiRun)} == {"clear", "restore"}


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
            "watch_note": "A sourced sentence.", "storyboard_enabled": True}
    r = client.patch(f"/api/admin/film-review/{SPIRITED}/guide", headers=admin, json=edit)
    assert r.status_code == 200
    g = r.json()
    assert g["guide"]["circles"]["self"]["reflect"] == "In my own words?" and g["guide_edited_at"]
    assert [e["text"] for e in g["guide"]["circles"]["self"]["examples"]] == ["If a, b.", "If c, d.", "If e, f."]
    assert g["watch_note"] == "A sourced sentence." and g["storyboard_enabled"] is True
    assert prompts(client)["ai"]["reflect"][0]["content"] == "In my own words?"
    # Starting it over would throw the edit away: refused.
    assert client.delete(f"/api/admin/films/{SPIRITED}/ai", headers=admin).status_code == 409
    # A practice keeps exactly three examples.
    two = {"circles": {"self": {"examples": ["If a, b.", "If c, d."]}}}
    assert client.patch(f"/api/admin/film-review/{SPIRITED}/guide", headers=admin, json=two).status_code == 409


def test_the_lgn_fields_can_be_set_without_counting_as_an_edit_of_the_text(client, admin, db):
    ext = open_film(client, db)
    make_guide(db, ext, "held", held_reason="harmful_by_design")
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
    assert rows[SPIRITED]["guide_status"] == "published"


def test_the_editor_also_shows_the_draft_of_a_guide_that_failed_review(client, admin, db):
    ext = open_film(client, db)
    make_guide(db, ext, "universal_only", held_reason="failed_review", guide=stub_guide())
    assert len(client.get(f"/api/admin/films/{SPIRITED}", headers=admin).json()["ai"]) == 6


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
    assert cost["today"]["without_cost"] == 0 and cost["started_this_month"] == 1
    assert cost["monthly_cap"] == settings.FILM_AI_MONTHLY_CAP and 1 <= cost["allowed_so_far"] <= cost["monthly_cap"]


# ------------------------------------------------------------ choosing models, and a dry run


def test_the_admin_chooses_a_model_and_effort_per_step(client, admin, db):
    view = client.get("/api/admin/film-ai/models", headers=admin).json()
    assert set(view["slots"]) == {"research", "writing", "review", "heavy_writing", "heavy_review"}
    assert view["efforts"] == ["low", "medium", "high", "xhigh", "max"]
    assert view["listed"] is False  # no key in tests: the price table's models, unlisted by Anthropic
    ids = [m["id"] for m in view["available"]]
    assert "claude-haiku-5-5" in ids and "claude-sonnet-5-6" in ids
    assert view["available"][0]["output"] <= view["available"][-1]["output"]  # cheapest first

    saved = client.put("/api/admin/film-ai/models", headers=admin, json={"slots": {
        "heavy_writing": {"model": "claude-sonnet-5-6", "effort": "medium"}, "writing": {"effort": "low"}}}).json()
    assert saved["slots"]["heavy_writing"]["model"] == "claude-sonnet-5-6" and saved["slots"]["heavy_writing"]["effort"] == "medium"
    assert saved["slots"]["writing"]["picked"] == {"model": "", "effort": "low"}
    assert client.put("/api/admin/film-ai/models", headers=admin, json={"slots": {"writing": {"effort": "extreme"}}}).status_code == 422
    assert client.put("/api/admin/film-ai/models", headers=admin, json={"slots": {"casting": {"model": "x"}}}).status_code == 422
    assert client.put("/api/admin/film-ai/models", json={"slots": {}}).status_code == 401


def test_a_dry_run_writes_a_guide_without_saving_emailing_or_counting_it(client, admin, db, alerts, monkeypatch):
    asked = []
    complete = StubLLM.complete

    async def recording(self, **kw):
        asked.append((kw["step"], kw["model"], kw["effort"]))
        return await complete(self, **kw)

    monkeypatch.setattr(StubLLM, "complete", recording)
    open_film(client, db)
    r = client.post("/api/admin/film-ai/dry-run", headers=admin,
                    json={"tmdb_id": SPIRITED, "slots": {"writing": {"model": "claude-x", "effort": "low"}}})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["status"] == "published" and body["guide"]["circles"]["self"]["reflect"].startswith("[Sample]")
    assert [st["step"] for st in body["steps"]] == ["research", "writing", "review"] and "input" not in body["steps"][0]
    assert asked[1] == ("writing", "claude-x", "low")  # the override ran
    # Nothing of it is kept: no guide, no run in the log, nothing against the month, no email.
    assert db.query(models.FilmGuide).count() == 0 and db.query(models.FilmAiRun).count() == 0
    assert fp.runs_this_month(db) == 0 and alerts == []
    # The override was for that run only.
    assert client.get("/api/admin/film-ai/models", headers=admin).json()["slots"]["writing"]["picked"] is None


def test_a_dry_run_of_a_held_film_emails_nobody(client, admin, db, monkeypatch):
    """A real run emails LGN when a film is held; a dry run never does."""
    research = StubLLM._research
    monkeypatch.setattr(StubLLM, "_research", lambda self, user: {**research(self, user), "harmful_by_design": True,
                                                                  "harmful_by_design_reason": "[Sample] test"})
    monkeypatch.setattr(settings, "FILM_ALERT_EMAILS", "lgn@example.org")
    monkeypatch.setattr(settings, "RESEND_API_KEY", "test-key")
    sent = []
    monkeypatch.setattr(notify.httpx, "post", lambda *a, **k: sent.append(k))
    open_film(client, db)
    assert client.post("/api/admin/film-ai/dry-run", headers=admin, json={"tmdb_id": SPIRITED}).json()["status"] == "held"
    assert sent == []
    notify.alert("a real alert")  # outside the dry run, email goes out as before
    assert len(sent) == 1


def test_the_admin_sets_the_monthly_cap_and_the_pipeline_honours_it(client, admin, db):
    settings.FILM_AI_ENABLED = True
    cost = client.get("/api/admin/film-ai/cost", headers=admin).json()
    assert (cost["monthly_cap"], cost["monthly_cap_default"], cost["monthly_cap_source"]) == (1500, 1500, "default")

    set_zero = client.put("/api/admin/film-ai/cap", headers=admin, json={"monthly_cap": 0}).json()
    assert set_zero["monthly_cap"] == 0 and set_zero["monthly_cap_source"] == "admin" and set_zero["allowed_so_far"] == 0
    open_film(client, db)
    assert client.post(f"/api/films/{SPIRITED}/ai").json() == {"status": "none"}  # nothing to hand out: stays on Universal
    assert db.query(models.FilmAiRun).count() == 0

    back = client.put("/api/admin/film-ai/cap", headers=admin, json={"monthly_cap": None}).json()
    assert back["monthly_cap"] == 1500 and back["monthly_cap_source"] == "default"  # cleared: the server's again
    assert client.post(f"/api/films/{SPIRITED}/ai").json()["status"] == "published"

    assert client.put("/api/admin/film-ai/cap", headers=admin, json={"monthly_cap": -1}).status_code == 422
    assert client.put("/api/admin/film-ai/cap", json={"monthly_cap": 5}).status_code == 401
