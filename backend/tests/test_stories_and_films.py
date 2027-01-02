"""Stories and films in one admin: a story linked to its TMDB film, the guide switch and the note of care on
every story and film, stored titles and the paged film list, and the inboxes narrowed to one film."""
from datetime import datetime, timedelta

from app import models

SPIRITED, FORREST, NEMO = 129, 13, 12


def story(db):
    return db.query(models.Capsule).filter_by(title="Lightpoles").one()


def list_films(client, admin, **query):
    return client.get("/api/admin/films", headers=admin, params=query).json()


# ------------------------------------------------- a story linked to its TMDB film


def test_a_story_linked_to_its_tmdb_film_is_that_film_everywhere(client, admin, db):
    sid = story(db).id
    assert client.patch(f"/api/admin/capsules/{sid}", headers=admin, json={"tmdb_id": SPIRITED}).status_code == 200

    # Search lists the story in place of the TMDB film, once.
    results = client.get("/api/films/search?q=spirited").json()["results"]
    assert [(r["source"], r["capsule_id"]) for r in results] == [("lgn", sid)]
    # The film's page sends the visitor to the story, and stores nothing about the film.
    assert client.get(f"/api/films/{SPIRITED}").json()["lgn_capsule_id"] == sid
    assert db.query(models.ExternalFilm).count() == 0
    # The admin opens it with the stories, not as a Go Beyond film.
    assert client.post("/api/admin/films", headers=admin, json={"tmdb_id": SPIRITED}).status_code == 409

    # One story per TMDB film.
    other = client.post("/api/admin/capsules", headers=admin, json={"month": "2031-01", "title": "Other", "is_active": False}).json()
    try:
        assert client.patch(f"/api/admin/capsules/{other['id']}", headers=admin, json={"tmdb_id": SPIRITED}).status_code == 400
    finally:
        client.delete(f"/api/admin/capsules/{other['id']}", headers=admin)

    # Unlinked, the film is a Go Beyond film again.
    client.patch(f"/api/admin/capsules/{sid}", headers=admin, json={"tmdb_id": None})
    assert client.get(f"/api/films/{SPIRITED}").json()["lgn_capsule_id"] is None


def test_a_film_opened_before_its_story_was_linked_leaves_the_go_beyond_list(client, admin, db):
    client.get(f"/api/films/{SPIRITED}")
    client.get(f"/api/films/{FORREST}")
    client.patch(f"/api/admin/capsules/{story(db).id}", headers=admin, json={"tmdb_id": SPIRITED})
    assert [f["tmdb_id"] for f in list_films(client, admin)["films"]] == [FORREST]


# ------------------------------------------------- the guide switch and the note of care on a story


def test_a_storys_guide_off_puts_its_page_on_universal_and_the_admin_keeps_it(client, admin, db):
    sid = story(db).id
    row = client.post(f"/api/admin/capsules/{sid}/reflections", headers=admin,
                      json={"title": "Self question", "content": "What stayed with you?", "dimension": "self"}).json()
    try:
        assert client.get(f"/api/capsules/{sid}").json()["reflections"]
        client.patch(f"/api/admin/capsules/{sid}", headers=admin, json={"guide_off": True})
        public = client.get(f"/api/capsules/{sid}").json()
        assert public["guide_off"] is True and public["reflections"] == [] and public["practices"] == []
        assert client.get(f"/api/admin/capsules/{sid}", headers=admin).json()["reflections"]  # nothing is deleted
    finally:
        client.delete(f"/api/admin/reflections/{row['id']}", headers=admin)


def test_a_storys_note_of_care_is_a_switch_and_optional_words(client, admin, db):
    sid = story(db).id
    client.patch(f"/api/admin/capsules/{sid}", headers=admin, json={"care_note_shown": True, "care_note": "   "})
    body = client.get(f"/api/capsules/{sid}").json()
    assert body["care_note_shown"] is True and body["care_note"] is None  # empty: the standard words


# ------------------------------------------------- a film's settings


def test_a_films_note_of_care_and_behind_the_film_are_lgns_to_set(client, admin):
    client.get(f"/api/films/{SPIRITED}")
    assert client.get(f"/api/films/{SPIRITED}").json()["care_note_shown"] is None  # automatic
    client.patch(f"/api/admin/films/{SPIRITED}", headers=admin,
                 json={"care_note_shown": False, "bts_intention": " Why it was made. ", "bts_process": ""})
    body = client.get(f"/api/films/{SPIRITED}").json()
    assert body["care_note_shown"] is False and body["bts_intention"] == "Why it was made." and body["bts_process"] is None
    client.patch(f"/api/admin/films/{SPIRITED}", headers=admin, json={"care_note_shown": None})
    assert client.get(f"/api/films/{SPIRITED}").json()["care_note_shown"] is None


# ------------------------------------------------- stored titles and the paged list


def test_a_visit_stores_the_title_and_the_list_refreshes_an_old_one(client, admin, db):
    client.get(f"/api/films/{SPIRITED}")
    ext = db.query(models.ExternalFilm).one()
    assert (ext.title, ext.year) == ("Spirited Away", 2001) and ext.title_checked_at
    ext.title, ext.title_checked_at = "Old name", datetime.utcnow() - timedelta(days=200)
    db.commit()
    assert list_films(client, admin)["films"][0]["title"] == "Spirited Away"


def test_the_film_list_pages_searches_and_filters_by_version(client, admin):
    for tmdb_id in (SPIRITED, FORREST, NEMO):
        client.get(f"/api/films/{tmdb_id}")
    client.post(f"/api/admin/films/{FORREST}/prompts/reflect", headers=admin, json={"dimension": "self", "content": "Ours?"})

    everything = list_films(client, admin)
    assert everything["total"] == 3 and [f["tmdb_id"] for f in everything["films"]] == [NEMO, FORREST, SPIRITED]  # newest first
    assert everything["counts"] == {"all": 3, "ai": 0, "lgn": 1, "filmmaker": 0, "none": 2}
    assert [f["tmdb_id"] for f in list_films(client, admin, filter="lgn")["films"]] == [FORREST]
    assert [f["title"] for f in list_films(client, admin, q="nemo")["films"]] == ["Finding Nemo"]
    page = list_films(client, admin, offset=1, limit=1)
    assert page["total"] == 3 and [f["tmdb_id"] for f in page["films"]] == [FORREST]
    assert client.get("/api/admin/films?filter=mystery", headers=admin).status_code == 422


# ------------------------------------------------- the inboxes, narrowed to one film


def test_the_inboxes_narrow_to_one_story_or_film(client, admin, db):
    sid = story(db).id
    for capsule_id, tmdb_id in ((sid, None), (None, SPIRITED), (None, FORREST)):
        db.add(models.QuestionFeedback(capsule_id=capsule_id, tmdb_id=tmdb_id, section="reflect", dimension="self",
                                       version="universal", question="Q?"))
    db.commit()
    try:
        def ids(**query):
            items = client.get("/api/admin/question-feedback", headers=admin, params=query).json()
            return sorted(((i["capsule_id"], i["tmdb_id"]) for i in items), key=str)
        assert ids(tmdb_id=SPIRITED) == [(None, SPIRITED)]
        assert ids(capsule_id=sid) == [(sid, None)]
        # A story linked to its TMDB film gets both.
        assert ids(capsule_id=sid, tmdb_id=SPIRITED) == sorted([(None, SPIRITED), (sid, None)], key=str)
        assert len(ids()) == 3
    finally:
        db.query(models.QuestionFeedback).delete()
        db.commit()


def test_a_filmmaker_request_keeps_the_tmdb_film_it_was_about(client, admin):
    base = {"film_year": "2001", "role": "director", "name": "A Maker", "email": "maker@example.com", "work_link": "https://example.com"}
    assert client.post("/api/submissions/filmmaker-request", json={**base, "film_title": "Spirited Away", "tmdb_id": SPIRITED}).status_code == 201
    items = client.get("/api/admin/filmmaker-requests", headers=admin, params={"tmdb_id": SPIRITED}).json()
    assert [(i["film_title"], i["tmdb_id"]) for i in items] == [("Spirited Away", SPIRITED)]


# ------------------------------------------------- every Go Beyond film's Storyboard


def _post(client, **film):
    body = {"content": "It stayed with me.", "author_name": "Ana", "author_last_name": "Ruiz", "author_email": "ana@example.com",
            "consent_to_share": True, **film}
    r = client.post("/api/submissions/storyboard", json=body)
    assert r.status_code == 201, r.text
    return r.json()["id"]


def test_a_go_beyond_films_storyboard_shows_its_own_approved_posts(client, admin, db):
    ours = _post(client, film_title="Spirited Away", film_year="2001", tmdb_id=SPIRITED)
    _post(client, film_title="Forrest Gump", tmdb_id=FORREST)
    _post(client, film_title="Spirited Away", film_year="2001")  # typed, not chosen from the search: no TMDB film
    try:
        assert client.get(f"/api/storyboard/films/{SPIRITED}").json()["stories"] == []  # nothing until approved
        queue = client.get("/api/admin/storyboard", headers=admin, params={"tmdb_id": SPIRITED}).json()
        assert [i["id"] for i in queue] == [ours] and queue[0]["tmdb_id"] == SPIRITED
        client.patch(f"/api/admin/storyboard/{ours}", headers=admin, json={"is_approved": True})
        stories = client.get(f"/api/storyboard/films/{SPIRITED}").json()["stories"]
        assert [s["id"] for s in stories] == [ours] and stories[0]["film_title"] == "Spirited Away"
    finally:
        db.query(models.StoryboardSubmission).delete()
        db.commit()


def test_a_post_about_a_tmdb_film_that_is_lgns_story_goes_to_the_story(client, admin, db):
    sid = story(db).id
    client.patch(f"/api/admin/capsules/{sid}", headers=admin, json={"tmdb_id": SPIRITED})
    item = _post(client, film_title="Spirited Away", tmdb_id=SPIRITED)
    try:
        row = db.get(models.StoryboardSubmission, item)
        assert (row.capsule_id, row.tmdb_id, row.film_title) == (sid, None, None)
    finally:
        db.query(models.StoryboardSubmission).delete()
        db.commit()


def test_an_admin_can_correct_a_post_before_and_after_it_is_approved(client, admin, db):
    sid = story(db).id
    item = _post(client, capsule_id=sid, content="It stayed wth me.", author_location="Tulsaa")
    url = f"/api/admin/storyboard/{item}"
    public = lambda: client.get(f"/api/capsules/{sid}/storyboard").json()["stories"]
    try:
        # In review: the edit saves, and the post still waits for a decision.
        r = client.patch(url, headers=admin, json={"content": " It stayed with me. ", "author_location": "Tulsa"})
        assert r.status_code == 200 and r.json()["status"] == "pending" and r.json()["content"] == "It stayed with me."
        assert public() == []
        # Published: the edit shows, and it stays published.
        client.patch(url, headers=admin, json={"is_approved": True})
        assert client.patch(url, headers=admin, json={"author_name": "Anna"}).json()["status"] == "approved"
        [shown] = public()
        assert (shown["content"], shown["author_name"], shown["author_location"]) == ("It stayed with me.", "Anna", "Tulsa")
        # Refused: an empty story, a name of LGN's film, no password.
        assert client.patch(url, headers=admin, json={"content": "  "}).status_code == 422
        assert client.patch(url, headers=admin, json={"content": None}).status_code == 422
        assert client.patch(url, headers=admin, json={"film_title": "Another"}).status_code == 422
        assert client.patch(url, json={"content": "Hello"}).status_code == 401
        assert public()[0]["content"] == "It stayed with me."
    finally:
        db.query(models.StoryboardSubmission).delete()
        db.commit()


def test_only_a_typed_film_can_be_corrected_on_a_post(client, admin, db):
    typed = _post(client, film_title="Spirted Away", film_year="2001")
    chosen = _post(client, film_title="Spirited Away", tmdb_id=SPIRITED)
    try:
        fixed = client.patch(f"/api/admin/storyboard/{typed}", headers=admin, json={"film_title": "Spirited Away"})
        assert fixed.json()["film_title"] == "Spirited Away" and fixed.json()["film_year"] == "2001"
        assert client.patch(f"/api/admin/storyboard/{typed}", headers=admin, json={"film_title": ""}).status_code == 422
        assert client.patch(f"/api/admin/storyboard/{chosen}", headers=admin, json={"film_title": "X"}).status_code == 422
    finally:
        db.query(models.StoryboardSubmission).delete()
        db.commit()


def test_a_post_can_be_deleted_at_any_point_of_review(client, admin, db):
    sid = story(db).id
    try:
        for decision in (None, True, False):  # waiting, on the storyboard, declined
            item = _post(client, capsule_id=sid)
            url = f"/api/admin/storyboard/{item}"
            if decision is not None:
                client.patch(url, headers=admin, json={"is_approved": decision})
            assert client.delete(url).status_code == 401
            assert client.delete(url, headers=admin).status_code == 204
            assert client.delete(url, headers=admin).status_code == 404
        assert client.get("/api/admin/storyboard", headers=admin).json() == []
        assert client.get(f"/api/capsules/{sid}/storyboard").json()["stories"] == []
    finally:
        db.query(models.StoryboardSubmission).delete()
        db.commit()


def test_delete_all_declined_reaches_only_the_other_films_when_asked(client, admin, db):
    lgn, other, waiting = _post(client, capsule_id=story(db).id), _post(client, film_title="Heat"), _post(client, film_title="Ran")
    try:
        for item in (lgn, other):
            client.patch(f"/api/admin/storyboard/{item}", headers=admin, json={"is_approved": False})
        assert client.delete("/api/admin/storyboard/declined", headers=admin, params={"capsule_id": 0}).json() == {"deleted": 1}
        assert {i["id"] for i in client.get("/api/admin/storyboard", headers=admin).json()} == {lgn, waiting}
    finally:
        db.query(models.StoryboardSubmission).delete()
        db.commit()
