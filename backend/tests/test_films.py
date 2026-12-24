from app import film_ai, film_llm, film_pipeline, models, tmdb
from app.config import settings

SPIRITED = 129


def _write(client, admin, kind, dimension="self", tmdb_id=SPIRITED, text=None):
    """LGN's whole set for one kind, as the editor saves it: one question (Reflect) or action (Practice).
    `text` None writes the default; an empty list clears the kind."""
    item = {"dimension": dimension, **({"content": text or "Ours?"} if kind == "reflect" else {"steps": text or "Do it."})}
    r = client.put(f"/api/admin/films/{tmdb_id}/prompts/{kind}", headers=admin, json={"items": [item]})
    assert r.status_code == 200, r.text
    return r.json()


# ---------------------------------------------------------------- search

def test_search_finds_film_and_hides_adult(client):
    assert [r["tmdb_id"] for r in client.get("/api/films/search?q=spirited").json()["results"]] == [SPIRITED]
    assert client.get("/api/films/search?q=adult").json()["results"] == []


def test_search_short_query_is_empty(client):
    assert client.get("/api/films/search?q=a").json()["results"] == []


def test_search_lists_lgn_films_first_and_dedupes(client):
    results = client.get("/api/films/search?q=lightpoles").json()["results"]
    assert results and results[0]["source"] == "lgn" and results[0]["capsule_id"]


def test_search_is_rate_limited(client):
    codes = {client.get("/api/films/search?q=spirited").status_code for _ in range(45)}
    assert 429 in codes


# ---------------------------------------------------------------- details / prompts

def test_unknown_film_is_404_and_creates_nothing(client, db):
    assert client.get("/api/films/42424242").status_code == 404
    assert db.query(models.ExternalFilm).count() == 0


def test_adult_and_nc17_films_are_not_found_and_never_stored(client, db):
    assert client.get("/api/films/999001").status_code == 404  # TMDB-adult
    assert client.get("/api/films/999002").status_code == 404  # rated NC-17
    assert db.query(models.ExternalFilm).count() == 0


def test_details_creates_row_and_never_returns_overview(client, db):
    body = client.get(f"/api/films/{SPIRITED}").json()
    assert "overview" not in body and body["director"] == "Hayao Miyazaki"
    assert db.query(models.ExternalFilm).filter_by(tmdb_id=SPIRITED).count() == 1


def test_a_film_with_no_guide_of_its_own_shows_universal(client):
    body = client.get(f"/api/films/{SPIRITED}/prompts").json()
    assert body["default_sources"] == {"reflect": "universal", "practice": "universal"}
    # Universal is the site-wide guide (/api/guide), which the page reads itself: this sends only
    # what is the film's own, and there is none yet.
    assert body["default"] == {"reflect": [], "practice": []}
    assert body["ai"] is None
    assert body["guide"]["status"] == "none" and body["guide"]["hold"] is None


def test_lgn_set_replaces_universal_per_kind_never_mixed(client, admin):
    client.get(f"/api/films/{SPIRITED}")
    _write(client, admin, "reflect", text="Custom self question?")
    body = client.get(f"/api/films/{SPIRITED}/prompts").json()
    assert body["default_sources"] == {"reflect": "lgn", "practice": "universal"}
    # Only the one custom reflect row: neighbor/world are NOT filled from universal.
    assert [p["content"] for p in body["default"]["reflect"]] == ["Custom self question?"]
    assert body["default"]["practice"] == []


def test_care_note_and_logline_are_public(client, admin):
    client.get(f"/api/films/{SPIRITED}")
    client.patch(f"/api/admin/films/{SPIRITED}", headers=admin, json={"care_note": "Be gentle.", "logline": "A girl."})
    body = client.get(f"/api/films/{SPIRITED}").json()
    assert body["care_note"] == "Be gentle." and body["logline"] == "A girl."


# ---------------------------------------------------------------- AI-started guides, through the API
# (the pipeline's own behaviour is tested in test_film_pipeline.py; this is the page's side of it)


def test_kill_switch_means_no_ai(client):
    client.get(f"/api/films/{SPIRITED}")
    assert client.post(f"/api/films/{SPIRITED}/ai").json() == {"status": "none"}


def test_a_visit_writes_a_guide_once_and_the_page_gets_it(client, db):
    settings.FILM_AI_ENABLED = True  # development, no key: clearly marked sample guides
    client.get(f"/api/films/{SPIRITED}")
    assert client.post(f"/api/films/{SPIRITED}/ai").json() == {"status": "published"}

    body = client.get(f"/api/films/{SPIRITED}/prompts").json()
    assert len(body["ai"]["reflect"]) == 3 and len(body["ai"]["practice"]) == 3
    assert body["default_sources"] == {"reflect": "universal", "practice": "universal"}  # Universal is still the default
    assert body["guide"]["status"] == "published" and body["guide"]["hold"] is None
    # A practice is its instruction, then its examples: how the page lays it out.
    first_practice = body["ai"]["practice"][0]["steps"].splitlines()
    assert len(first_practice) == 4 and first_practice[1].startswith("If ")
    assert body["ai"]["reflect"][0]["content"].startswith("[Sample]")

    # Asking again changes nothing and runs nothing more.
    assert client.post(f"/api/films/{SPIRITED}/ai").json()["status"] == "published"
    assert db.query(models.FilmAiRun).count() == 1


def test_nothing_internal_reaches_the_page(client, db):
    settings.FILM_AI_ENABLED = True
    client.get(f"/api/films/{SPIRITED}")
    client.post(f"/api/films/{SPIRITED}/ai")
    text = client.get(f"/api/films/{SPIRITED}/prompts").text
    for secret in ('"brief"', '"story_full"', '"sources"', '"prompt_versions"', '"held_reason"', '"tags"', '"review"',
                   '"review_reason"', '"lgn_cleared"', '"rating_override"'):
        assert secret not in text, secret


def test_ai_needs_the_page_to_have_been_opened(client):
    settings.FILM_AI_ENABLED = True
    assert client.post(f"/api/films/{SPIRITED}/ai").status_code == 404


def test_an_ai_off_film_never_gets_a_guide(client, admin, db):
    settings.FILM_AI_ENABLED = True
    client.get(f"/api/films/{SPIRITED}")
    client.patch(f"/api/admin/films/{SPIRITED}", headers=admin, json={"handling": "ai_off"})
    assert client.post(f"/api/films/{SPIRITED}/ai").json()["status"] == "none"
    assert db.query(models.FilmGuide).count() == 0 and db.query(models.FilmAiRun).count() == 0  # generation never runs for it


def test_the_monthly_allowance_keeps_new_films_on_universal_once_it_is_used(client, db):
    """(The arithmetic of the allowance is tested with the pipeline; this is the endpoint honouring it.)"""
    settings.FILM_AI_ENABLED = True
    client.get(f"/api/films/{SPIRITED}")
    client.get("/api/films/13")
    settings.FILM_AI_MONTHLY_CAP = 0  # nothing to hand out
    assert client.post(f"/api/films/{SPIRITED}/ai").json() == {"status": "none"}  # stays on Universal
    assert db.query(models.FilmAiRun).count() == 0
    settings.FILM_AI_MONTHLY_CAP = 1500  # today's share is more than one
    assert client.post(f"/api/films/{SPIRITED}/ai").json()["status"] == "published"
    assert db.query(models.FilmAiRun).count() == 1


# ---------------------------------------------------------------- admin

def test_admin_endpoints_need_the_password(client):
    for method, url in [("get", "/api/admin/films"), ("get", "/api/admin/film-feedback"),
                        ("put", "/api/admin/films/129/prompts/reflect"), ("get", "/api/admin/film-review"),
                        ("get", "/api/admin/film-ai/prompts"), ("get", "/api/admin/film-ai/cost")]:
        assert getattr(client, method)(url).status_code in (401, 503)


def test_starting_a_guide_over_clears_it_so_the_next_visit_writes_a_new_one(client, admin, db):
    settings.FILM_AI_ENABLED = True
    client.get(f"/api/films/{SPIRITED}")
    client.post(f"/api/films/{SPIRITED}/ai")
    r = client.delete(f"/api/admin/films/{SPIRITED}/ai", headers=admin).json()
    assert r["ai"] == [] and r["guide"]["status"] == "none"
    assert client.get(f"/api/films/{SPIRITED}/prompts").json()["ai"] is None
    assert client.post(f"/api/films/{SPIRITED}/ai").json()["status"] == "published"
    assert db.query(models.FilmAiRun).count() == 2  # the log keeps both


def test_prompt_validation(client, admin):
    client.get(f"/api/films/{SPIRITED}")
    url = f"/api/admin/films/{SPIRITED}/prompts/reflect"
    blank = client.put(url, headers=admin, json={"items": [{"dimension": "self", "content": " "}]})
    assert blank.status_code == 422  # a Reflect question needs its text
    twice = client.put(url, headers=admin, json={"items": [{"dimension": "self", "content": "A?"}, {"dimension": "self", "content": "B?"}]})
    assert twice.status_code == 422  # one per circle
    practice = client.put(f"/api/admin/films/{SPIRITED}/prompts/practice", headers=admin, json={"items": [{"dimension": "self"}]})
    assert practice.status_code == 422  # a Practice action needs a step
    assert client.put("/api/admin/films/424242/prompts/reflect", headers=admin, json={"items": []}).status_code == 404


def test_admin_can_add_film_but_not_adult(client, admin):
    assert client.post("/api/admin/films", headers=admin, json={"tmdb_id": 13}).status_code == 201
    assert client.post("/api/admin/films", headers=admin, json={"tmdb_id": 999001}).status_code == 422
    rows = client.get("/api/admin/films", headers=admin).json()
    assert rows[0]["title"] == "Forrest Gump"


# ---------------------------------------------------------------- feedback

def test_feedback_lands_in_inbox_and_is_triaged(client, admin):
    client.get(f"/api/films/{SPIRITED}")
    r = client.post("/api/submissions/film-feedback", json={
        "type": "not_found", "film_title": "An obscure short", "film_year_typed": "1998", "message": "From a festival."})
    assert r.status_code == 201
    items = client.get("/api/admin/film-feedback", headers=admin).json()
    assert len(items) == 1 and items[0]["status"] == "new" and items[0]["film_title"] == "An obscure short"
    done = client.patch(f"/api/admin/film-feedback/{items[0]['id']}", headers=admin, json={"status": "resolved"})
    assert done.json()["status"] == "resolved"


def test_feedback_validation_and_honeypot(client, admin):
    assert client.post("/api/submissions/film-feedback", json={"type": "suggestion", "message": "x"}).status_code == 422  # not a type any more
    assert client.post("/api/submissions/film-feedback", json={"type": "not_found"}).status_code == 422
    assert client.post("/api/submissions/film-feedback", json={"type": "not_found", "film_title": "Obscure"}).status_code == 201
    bot = client.post("/api/submissions/film-feedback", json={"type": "not_found", "film_title": "spam", "website": "x"})
    assert bot.status_code == 201  # looks successful...
    assert len(client.get("/api/admin/film-feedback", headers=admin).json()) == 1  # ...but nothing stored


def test_feedback_is_rate_limited(client):
    codes = [client.post("/api/submissions/film-feedback", json={"type": "not_found", "film_title": "hi"}).status_code
             for _ in range(8)]
    assert 429 in codes


# ---------------------------------------------------------------- feature flag

FLAG = "/api/admin/features/beyond-the-screen"


def test_flag_uses_server_default_until_admin_sets_it(client, admin):
    assert client.get("/api/features").json() == {"beyond_the_screen": True}
    state = client.get(FLAG, headers=admin).json()
    assert state == {"enabled": True, "source": "default", "default": True}

    settings.BEYOND_THE_SCREEN_ENABLED = False
    assert client.get("/api/features").json() == {"beyond_the_screen": False}


def test_flag_off_hides_every_visitor_route_but_not_admin(client, admin):
    r = client.put(FLAG, json={"enabled": False}, headers=admin)
    assert r.json() == {"enabled": False, "source": "admin", "default": True}
    assert client.get("/api/features").json() == {"beyond_the_screen": False}

    assert client.get("/api/films/search?q=godfather").status_code == 404
    assert client.get("/api/films/278").status_code == 404
    assert client.get("/api/films/278/prompts").status_code == 404
    assert client.get("/api/films/278/watch").status_code == 404
    assert client.post("/api/films/278/ai").status_code == 404
    body = {"tmdb_id": 278, "film_title": "x", "type": "something_off", "message": "hello there"}
    assert client.post("/api/submissions/film-feedback", json=body).status_code == 404

    # LGN can keep preparing content while it is off.
    assert client.get("/api/admin/films", headers=admin).status_code == 200
    assert client.get("/api/admin/film-review", headers=admin).status_code == 200
    assert client.get("/api/admin/film-feedback", headers=admin).status_code == 200

    # And turning it back on restores the visitor routes at once.
    client.put(FLAG, json={"enabled": True}, headers=admin)
    assert client.get("/api/films/search?q=godfather").status_code == 200


def test_admin_switch_beats_default_and_null_clears_it(client, admin):
    settings.BEYOND_THE_SCREEN_ENABLED = False
    assert client.put(FLAG, json={"enabled": True}, headers=admin).json()["enabled"] is True
    assert client.get("/api/films/search?q=godfather").status_code == 200

    state = client.put(FLAG, json={"enabled": None}, headers=admin).json()
    assert state == {"enabled": False, "source": "default", "default": False}
    assert client.get("/api/films/search?q=godfather").status_code == 404


def test_flag_admin_routes_need_the_password(client):
    assert client.get(FLAG).status_code == 401
    assert client.put(FLAG, json={"enabled": False}).status_code == 401


# ------------------------------------------------------------------ TMDB auth


class _FakeResponse:
    def __init__(self, body):
        self._body = body

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def read(self):
        return self._body


def _capture(monkeypatch):
    seen = {}

    def fake_urlopen(request, timeout=None):
        seen["url"] = request.full_url
        seen["auth"] = request.get_header("Authorization")
        return _FakeResponse(b'{"results": []}')

    monkeypatch.setattr(tmdb.urllib.request, "urlopen", fake_urlopen)
    return seen


def test_token_goes_in_a_header_not_the_url(monkeypatch):
    monkeypatch.setattr(settings, "TMDB_READ_ACCESS_TOKEN", "tok123")
    monkeypatch.setattr(settings, "TMDB_API_KEY", "key456")
    seen = _capture(monkeypatch)
    tmdb.search("godfather")
    assert seen["auth"] == "Bearer tok123"
    assert "tok123" not in seen["url"] and "key456" not in seen["url"]


def test_api_key_alone_uses_the_query_string(monkeypatch):
    monkeypatch.setattr(settings, "TMDB_READ_ACCESS_TOKEN", "")
    monkeypatch.setattr(settings, "TMDB_API_KEY", "key456")
    seen = _capture(monkeypatch)
    tmdb.search("godfather")
    assert seen["auth"] is None and "api_key=key456" in seen["url"]
    assert not tmdb.is_fixture_mode()


# ------------------------------------------------------- AI: defaults, and what a real model needs


def test_ai_unset_is_on_in_development_and_off_elsewhere(monkeypatch):
    monkeypatch.setattr(settings, "FILM_AI_ENABLED", None)
    monkeypatch.setattr(settings, "ENV", "development")
    assert film_ai.ai_enabled() is True
    assert film_ai.can_generate() is True  # sample questions: no key needed

    monkeypatch.setattr(settings, "ENV", "production")
    assert film_ai.ai_enabled() is False
    assert film_ai.can_generate() is False

    monkeypatch.setattr(settings, "FILM_AI_ENABLED", False)  # explicit wins
    monkeypatch.setattr(settings, "ENV", "development")
    assert film_ai.can_generate() is False


def test_a_key_gives_the_real_model_with_tmdb_connected(monkeypatch):
    """TMDB has approved the use in writing, so a key is all a real model needs, anywhere."""
    monkeypatch.setattr(settings, "FILM_AI_ENABLED", True)
    monkeypatch.setattr(settings, "TMDB_READ_ACCESS_TOKEN", "tmdb-token")
    monkeypatch.setattr(settings, "ANTHROPIC_API_KEY", "a-real-looking-key")
    for env in ("development", "production"):
        monkeypatch.setattr(settings, "ENV", env)
        assert isinstance(film_llm.get_llm(), film_llm.AnthropicLLM) and film_ai.can_generate() is True
    # Without a key: samples in development, nothing anywhere else.
    monkeypatch.setattr(settings, "ANTHROPIC_API_KEY", "")
    assert film_llm.get_llm() is None and film_ai.can_generate() is False
    monkeypatch.setattr(settings, "ENV", "development")
    assert isinstance(film_llm.get_llm(), film_llm.StubLLM)


def test_a_key_alone_is_fine_without_tmdb(monkeypatch):
    # Sample films (no TMDB credential) are not TMDB content, so a model may write for them.
    monkeypatch.setattr(settings, "FILM_AI_ENABLED", True)
    monkeypatch.setattr(settings, "ANTHROPIC_API_KEY", "a-real-looking-key")
    monkeypatch.setattr(settings, "ENV", "development")
    assert not tmdb.has_credentials()
    assert isinstance(film_llm.get_llm(), film_llm.AnthropicLLM) and film_ai.can_generate() is True


def test_no_key_in_production_means_no_ai(monkeypatch):
    monkeypatch.setattr(settings, "FILM_AI_ENABLED", True)
    monkeypatch.setattr(settings, "ANTHROPIC_API_KEY", "")
    monkeypatch.setattr(settings, "ENV", "production")
    assert film_llm.get_llm() is None and film_ai.can_generate() is False


# ------------------------------ once LGN writes a kind, the AI-started guide goes away for it


def test_the_ai_started_guide_goes_away_for_a_kind_lgn_has_written(client, admin, db):
    settings.FILM_AI_ENABLED = True
    client.get(f"/api/films/{SPIRITED}")
    client.post(f"/api/films/{SPIRITED}/ai")
    before = client.get(f"/api/films/{SPIRITED}/prompts").json()
    assert len(before["ai"]["reflect"]) == 3 and len(before["ai"]["practice"]) == 3

    # LGN writes Reflect: Reflect is theirs now (the AI-started one goes away for it; Universal stays
    # beside it, client-side). Practice keeps Universal | AI-started.
    _write(client, admin, "reflect")
    body = client.get(f"/api/films/{SPIRITED}/prompts").json()
    assert body["default_sources"] == {"reflect": "lgn", "practice": "universal"}
    assert body["ai"]["reflect"] == [] and len(body["ai"]["practice"]) == 3

    # LGN writes Practice too: no AI-started guide is offered for either kind.
    _write(client, admin, "practice")
    body = client.get(f"/api/films/{SPIRITED}/prompts").json()
    assert body["default_sources"] == {"reflect": "lgn", "practice": "lgn"}
    assert body["ai"] is None

    # The guide itself is kept (admin can still read it)...
    assert db.query(models.FilmGuide).one().status == "published"
    assert len(client.get(f"/api/admin/films/{SPIRITED}", headers=admin).json()["ai"]) == 6

    # ...and an admin removing LGN's questions brings the AI-started choice back.
    for kind in ("reflect", "practice"):
        client.put(f"/api/admin/films/{SPIRITED}/prompts/{kind}", headers=admin, json={"items": []})
    body = client.get(f"/api/films/{SPIRITED}/prompts").json()
    assert body["default_sources"] == {"reflect": "universal", "practice": "universal"}
    assert len(body["ai"]["reflect"]) == 3 and len(body["ai"]["practice"]) == 3


def test_no_guide_is_written_once_lgn_covers_both_kinds(client, admin, db):
    settings.FILM_AI_ENABLED = True
    client.get(f"/api/films/{SPIRITED}")
    ext = db.query(models.ExternalFilm).filter_by(tmdb_id=SPIRITED).one()
    _write(client, admin, "reflect")
    assert film_ai.lgn_covers_every_kind(db, ext.id) is False

    # Practice is still open, so a guide is still worth writing.
    assert client.post(f"/api/films/{SPIRITED}/ai").json()["status"] == "published"

    # A film LGN has fully written never gets one (and costs nothing).
    client.get("/api/films/12")
    ext12 = db.query(models.ExternalFilm).filter_by(tmdb_id=12).one()
    for kind in ("reflect", "practice"):
        _write(client, admin, kind, tmdb_id=12)
    db.expire_all()
    assert film_ai.lgn_covers_every_kind(db, ext12.id) is True
    assert client.post("/api/films/12/ai").json() == {"status": "none"}
    assert db.query(models.FilmAiRun).filter_by(tmdb_id=12).count() == 0
    assert film_pipeline.runs_this_month(db) == 1  # only Spirited Away's


# ------------------------------------------------- stills and where to watch


def test_pick_still_prefers_a_textless_one_then_the_best_voted():
    pick = tmdb.pick_still
    titled = {"file_path": "/titled.jpg", "width": 3840, "iso_639_1": "en"}
    clean = {"file_path": "/clean.jpg", "width": 1920, "iso_639_1": None}
    clean_two = {"file_path": "/clean2.jpg", "width": 3840, "iso_639_1": None}
    tiny = {"file_path": "/tiny.jpg", "width": 400, "iso_639_1": None}
    # TMDB lists best-voted first: the first textless one wins, even below a titled one.
    assert pick({"backdrops": [titled, clean, clean_two]}).endswith("/w1280/clean.jpg")
    # No textless one: the best of those with text.
    assert pick({"backdrops": [titled]}).endswith("/w1280/titled.jpg")
    # Too small to fill the panel, or nothing at all: no still (the page uses the poster).
    assert pick({"backdrops": [tiny]}) is None
    assert pick({}) is None and pick(None) is None


def test_details_ask_for_images_and_carry_a_still(monkeypatch):
    seen = {}

    def fake_get(path, **params):
        seen.update(path=path, **params)
        return {"id": 5, "title": "T", "release_date": "2012-09-20", "overview": "", "genres": [],
                "credits": {"crew": [], "cast": []}, "poster_path": "/p.jpg", "adult": False,
                "images": {"backdrops": [{"file_path": "/s.jpg", "width": 1920, "iso_639_1": None}]},
                "release_dates": {"results": [{"iso_3166_1": "US", "release_dates": [
                    {"type": 3, "release_date": "2012-09-20", "certification": "PG-13"}]}]}}

    monkeypatch.setattr(settings, "TMDB_READ_ACCESS_TOKEN", "x")  # a credential, so not sample mode
    monkeypatch.setattr(tmdb, "_get", fake_get)
    film = tmdb.details(5)
    assert film["still_url"].endswith("/w1280/s.jpg") and film["poster_url"].endswith("/w342/p.jpg")
    # One call carries the credits, the images and the US rating (for who is included).
    assert seen["append_to_response"] == "credits,images,release_dates" and seen["include_image_language"] == "en,null"
    assert film["us_rating"] == "PG-13"


def test_watch_providers_get_their_own_link_or_fall_back_to_tmdbs_page(monkeypatch):
    def fake_get(path, **params):
        assert params["append_to_response"] == "watch/providers"
        return {"id": 7, "title": "The Goonies", "adult": False, "watch/providers": {"results": {
            "US": {"link": "https://www.themoviedb.org/movie/7-x/watch?locale=US",
                   "flatrate": [{"provider_id": 337, "provider_name": "Disney Plus", "display_priority": 2},
                                {"provider_id": 8, "provider_name": "Netflix", "display_priority": 1}],
                   "rent": [{"provider_id": 2, "provider_name": "Apple TV Store", "display_priority": 1},
                            {"provider_id": 2, "provider_name": "Apple TV Store", "display_priority": 1}],
                   "ads": [{"provider_id": 424242, "provider_name": "Some New Service", "display_priority": 1}]},
            "GB": {"link": "https://evil.example/steal", "buy": [{"provider_id": 9, "provider_name": "Amazon Prime Video", "display_priority": 1}]},
        }}}

    monkeypatch.setattr(settings, "TMDB_READ_ACCESS_TOKEN", "x")
    monkeypatch.setattr(tmdb, "_get", fake_get)

    us = tmdb.watch(7, "us")
    page = "https://www.themoviedb.org/movie/7-x/watch?locale=US"
    assert us["available"] and us["region"] == "US" and us["link"] == page
    by_kind = {g["kind"]: g["providers"] for g in us["groups"]}
    # Ranked by TMDB's own order, each platform with ITS OWN link.
    assert by_kind["stream"] == [
        {"name": "Netflix", "url": "https://www.netflix.com/search?q=The%20Goonies"},
        {"name": "Disney Plus", "url": "https://www.disneyplus.com/search/The%20Goonies"},
    ]
    # De-duplicated within a group.
    assert by_kind["rent"] == [{"name": "Apple TV Store", "url": "https://tv.apple.com/search?term=The%20Goonies"}]
    # A platform we have no search address for falls back to TMDB's page, never a dead button.
    assert by_kind["ads"] == [{"name": "Some New Service", "url": page}]

    # The region picks the store (Amazon UK), and a link that is not TMDB's is never passed on.
    gb = tmdb.watch(7, "GB")
    assert gb["link"] == "https://www.themoviedb.org/movie/7/watch"
    assert gb["groups"][0]["providers"] == [
        {"name": "Amazon Prime Video", "url": "https://www.amazon.co.uk/s?k=The%20Goonies&i=instant-video"}]

    # A region with nothing: say so, and still point at TMDB's page.
    nowhere = tmdb.watch(7, "FR")
    assert nowhere["available"] is False and nowhere["groups"] == []
    assert nowhere["link"] == "https://www.themoviedb.org/movie/7/watch"


def test_watch_endpoint_in_sample_mode(client, admin):
    body = client.get(f"/api/films/{SPIRITED}/watch").json()
    assert body["available"] and body["region"] == "US"
    assert [g["kind"] for g in body["groups"]] == ["stream", "free", "rent", "buy"]
    assert body["link"].startswith("https://www.themoviedb.org/")
    urls = {p["name"]: p["url"] for g in body["groups"] for p in g["providers"]}
    assert urls["Netflix (sample data)"] == "https://www.netflix.com/search?q=Spirited%20Away"
    assert urls["Apple TV Store (sample data)"] == "https://tv.apple.com/search?term=Spirited%20Away"
    assert urls["Amazon Video (sample data)"] == "https://www.amazon.com/s?k=Spirited%20Away&i=instant-video"
    assert urls["Sample Free Service"] == body["link"]  # unknown platform: TMDB's page
    # Region: two letters, any case; anything else means the default.
    assert client.get(f"/api/films/{SPIRITED}/watch?region=gb").json()["region"] == "GB"
    assert client.get(f"/api/films/{SPIRITED}/watch?region=nonsense").json()["region"] == "US"


def test_watch_endpoint_refuses_excluded_adult_and_unknown_films(client, admin):
    client.get(f"/api/films/{SPIRITED}")
    assert client.get(f"/api/films/{SPIRITED}/watch").status_code == 200
    client.post("/api/admin/film-review/129/exclude", headers=admin)  # LGN took it out: its page is the excluded message
    r = client.get(f"/api/films/{SPIRITED}/watch")
    assert r.status_code == 404 and r.json()["detail"] == "excluded"
    assert client.get("/api/films/999001/watch").status_code == 404   # an adult title
    assert client.get("/api/films/424242/watch").status_code == 404   # not a film


def test_film_details_carry_the_still_field(client):
    body = client.get(f"/api/films/{SPIRITED}").json()
    assert "still_url" in body and body["still_url"] is None  # sample films have none


# ----------------------------------------------- saving a whole set (the editor's Save)


def _set(client, admin, kind, items, tmdb_id=SPIRITED):
    return client.put(f"/api/admin/films/{tmdb_id}/prompts/{kind}", headers=admin, json={"items": items})


def _q(dimension, text):
    return {"dimension": dimension, "content": text}


def test_saving_a_set_replaces_the_whole_set_and_empty_goes_back_to_universal(client, admin):
    client.get(f"/api/films/{SPIRITED}")
    r = _set(client, admin, "reflect", [_q("world", "W?"), _q("self", "S?")])
    assert r.status_code == 200 and [(p["dimension"], p["content"]) for p in r.json()] == [("self", "S?"), ("world", "W?")]
    body = client.get(f"/api/films/{SPIRITED}/prompts").json()
    assert body["default_sources"]["reflect"] == "lgn" and len(body["default"]["reflect"]) == 2

    # Sending three replaces those two: nothing is left over from before.
    _set(client, admin, "reflect", [_q("self", "S2?"), _q("neighbor", "N2?"), _q("world", "W2?")])
    got = client.get(f"/api/admin/films/{SPIRITED}", headers=admin).json()["lgn"]
    assert sorted(p["content"] for p in got) == ["N2?", "S2?", "W2?"]

    # An emptied editor is an empty list: the film is back on the universal questions.
    assert _set(client, admin, "reflect", []).json() == []
    assert client.get(f"/api/films/{SPIRITED}/prompts").json()["default_sources"]["reflect"] == "universal"


def test_a_practice_set_keeps_title_steps_and_tip(client, admin):
    client.get(f"/api/films/{SPIRITED}")
    items = [{"dimension": "self", "title": " Sit with it ", "steps": "One.\nTwo.", "tips": "Be kind."},
             {"dimension": "world", "steps": "Do the thing."}]
    rows = _set(client, admin, "practice", items).json()
    assert rows[0]["title"] == "Sit with it" and rows[0]["steps"] == "One.\nTwo." and rows[0]["tips"] == "Be kind."
    assert rows[1]["title"] == "World practice"  # a missing title gets the usual default


def test_a_set_save_is_checked_before_anything_changes(client, admin):
    client.get(f"/api/films/{SPIRITED}")
    _set(client, admin, "reflect", [_q("self", "Keep me?")])
    bad = [
        ("reflect", [_q("self", "A?"), _q("self", "B?")]),              # two in one circle
        ("reflect", [{"dimension": "self", "content": "  "}]),            # a question needs text
        ("practice", [{"dimension": "self", "title": "No steps"}]),       # an action needs a step
        ("reflect", [_q("self", "1?"), _q("neighbor", "2?"), _q("world", "3?"), _q("self", "4?")]),  # too many
        ("reflect", [{"dimension": "galaxy", "content": "?"}]),           # not a circle
    ]
    for kind, items in bad:
        assert _set(client, admin, kind, items).status_code == 422, (kind, items)
    # None of the refused saves touched what was there.
    assert [p["content"] for p in client.get(f"/api/admin/films/{SPIRITED}", headers=admin).json()["lgn"]] == ["Keep me?"]
    assert client.put(f"/api/admin/films/{SPIRITED}/prompts/mystery", headers=admin, json={"items": []}).status_code == 422
    assert _set(client, admin, "reflect", [], tmdb_id=424242).status_code == 404  # not added yet
    assert client.put(f"/api/admin/films/{SPIRITED}/prompts/reflect", json={"items": []}).status_code == 401


def test_saving_one_kind_leaves_the_other_kind_and_the_guide_alone(client, admin, db):
    settings.FILM_AI_ENABLED = True
    client.get(f"/api/films/{SPIRITED}")
    client.post(f"/api/films/{SPIRITED}/ai")
    guide_before = db.query(models.FilmGuide).one().guide
    _set(client, admin, "practice", [{"dimension": "self", "steps": "Do it."}])
    _set(client, admin, "reflect", [_q("self", "Mine?")])
    _set(client, admin, "reflect", [])
    db.expire_all()
    g = db.query(models.FilmGuide).one()
    assert g.status == "published" and g.guide == guide_before
    lgn = client.get(f"/api/admin/films/{SPIRITED}", headers=admin).json()["lgn"]
    assert [(p["kind"], p["steps"]) for p in lgn] == [("practice", "Do it.")]


# ------------------------------------------- "Improve this question" on any film

def test_question_feedback_accepts_another_film_and_needs_exactly_one_film(client, db):
    url = "/api/submissions/question-feedback"
    body = {"tmdb_id": SPIRITED, "film_title": "Spirited Away", "section": "reflect", "dimension": "self",
            "version": "ai", "question": "What stayed with you?", "reasons": ["generic"]}
    assert client.post(url, json=body).status_code == 201
    row = db.query(models.QuestionFeedback).one()
    assert row.tmdb_id == SPIRITED and row.capsule_id is None and row.film_title == "Spirited Away"

    # A story or another film, never both and never neither.
    assert client.post(url, json={**body, "capsule_id": 1}).status_code == 422
    assert client.post(url, json={k: v for k, v in body.items() if k != "tmdb_id"}).status_code == 422

    # Gone with the feature, like the film pages themselves.
    settings.BEYOND_THE_SCREEN_ENABLED = False
    assert client.post(url, json=body).status_code == 404


# ------------------------------------------- Beyond the Screen interview, and "Improve this section" on any film

def test_the_interview_link_is_none_until_lgn_adds_one_and_must_be_a_link(client, admin):
    client.get(f"/api/films/{SPIRITED}")
    assert client.get(f"/api/films/{SPIRITED}").json()["interview_url"] is None  # the Watch tab then leaves the block out

    url = f"/api/admin/films/{SPIRITED}"
    assert client.patch(url, headers=admin, json={"interview_url": "javascript:alert(1)"}).status_code == 422
    assert client.patch(url, headers=admin, json={"interview_url": "www.youtube.com/watch?v=x"}).status_code == 422

    link = "https://www.youtube.com/watch?v=abc"
    assert client.patch(url, headers=admin, json={"interview_url": f"  {link} "}).json()["interview_url"] == link
    assert client.get(f"/api/films/{SPIRITED}").json()["interview_url"] == link
    # Emptying it takes the section away again.
    assert client.patch(url, headers=admin, json={"interview_url": ""}).json()["interview_url"] is None
    assert client.get(f"/api/films/{SPIRITED}").json()["interview_url"] is None


def test_section_feedback_accepts_another_film_and_needs_exactly_one_film(client, admin, db):
    url = "/api/submissions/section-feedback"
    body = {"tmdb_id": SPIRITED, "film_title": "Spirited Away", "section": "intention",
            "message": "Miyazaki has said it began with a friend's daughter.", "email": "fan@example.com"}
    assert client.post(url, json=body).status_code == 201
    row = db.query(models.SectionFeedback).one()
    assert row.tmdb_id == SPIRITED and row.capsule_id is None and row.film_title == "Spirited Away"
    listed = client.get("/api/admin/section-feedback", headers=admin).json()
    assert listed[0]["tmdb_id"] == SPIRITED and listed[0]["film_title"] == "Spirited Away"

    # A story or another film, never both and never neither.
    assert client.post(url, json={**body, "capsule_id": 1}).status_code == 422
    assert client.post(url, json={k: v for k, v in body.items() if k != "tmdb_id"}).status_code == 422

    # Gone with the feature, like the film pages themselves.
    settings.BEYOND_THE_SCREEN_ENABLED = False
    assert client.post(url, json=body).status_code == 404
