"""The Anthropic client, against a fake Anthropic: what is sent, what is read back, how failures
are named, what a call costs, what the server is given, and that only what TMDB approved ever
leaves the server. The real SDK builds every request, so the shapes are Anthropic's.

The fake is a tiny local HTTP server, so these tests don't depend on which HTTP library the SDK
uses (SDK versions differ: 2.x has its own, and rejects a plain httpx client). Nothing here touches the real network
or the developer's own `ant auth login`: every client is given a key and the fake's address."""

import asyncio
import http.server
import json
import threading
import time

import pytest

from app import film_llm, models
from app import film_pipeline as fp
from app.config import settings
from app.film_llm import MAX_CONTINUATIONS, THINKING_HEADROOM, AnthropicLLM, LLMError, anthropic_cost, anthropic_price, model_for


class FakeAnthropic:
    """Answers POSTs with whatever `handler(body)` returns: (status, json). Records every request."""

    def __init__(self, handler):
        self.requests = []
        outer = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers.get("content-length") or 0)) or b"{}")
                outer.requests.append({"path": self.path, "headers": {k.lower(): v for k, v in self.headers.items()}, "body": body})
                status, payload = handler(body)
                data = json.dumps(payload).encode()
                self.send_response(status)
                self.send_header("content-type", "application/json")
                self.send_header("content-length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def log_message(self, *args):
                pass

        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}"
        threading.Thread(target=self.server.serve_forever, kwargs={"poll_interval": 0.01}, daemon=True).start()

    @property
    def bodies(self):
        return [r["body"] for r in self.requests]

    def close(self):
        self.server.shutdown()
        self.server.server_close()


@pytest.fixture
def fake():
    started = []

    def start(handler):
        server = FakeAnthropic(handler)
        started.append(server)
        return server

    yield start
    for server in started:
        server.close()


def claude(server, **over):
    args = dict(api_key="test-key", max_searches=10, max_retries=0, base_url=server.url)
    args.update(over)
    return AnthropicLLM(**args)


def reply(content, *, stop_reason="end_turn", model="claude-haiku-5-5", tokens=(1000, 200), searches=0, thinking=None):
    """A Messages API answer."""
    usage = {"input_tokens": tokens[0], "output_tokens": tokens[1],
             "server_tool_use": {"web_search_requests": searches, "web_fetch_requests": 0}}
    if thinking is not None:
        usage["output_tokens_details"] = {"thinking_tokens": thinking}
    return 200, {
        "id": "msg_1", "type": "message", "role": "assistant", "model": model, "content": content,
        "stop_reason": stop_reason, "stop_sequence": None, "usage": usage,
    }


def error(status, kind, message):
    return status, {"type": "error", "error": {"type": kind, "message": message}}


def text(value):
    return {"type": "text", "text": value}


SEARCH = [
    {"type": "server_tool_use", "id": "srvtoolu_1", "name": "web_search", "input": {"query": "Paddington 2 2017"}},
    {"type": "web_search_tool_result", "tool_use_id": "srvtoolu_1", "content": [
        {"type": "web_search_result", "url": "https://example.com", "title": "Example", "encrypted_content": "x", "page_age": None}]},
]


def ask(llm, **over):
    args = dict(step="research", model="claude-haiku-5-5", system="SYSTEM", user="USER", search=True, max_tokens=500, timeout=30)
    args.update(over)
    return asyncio.run(llm.complete(**args))


@pytest.fixture(autouse=True)
def hermetic(monkeypatch):
    """No TMDB token, no key, no chosen models, whatever the developer's .env says."""
    for name in ("TMDB_READ_ACCESS_TOKEN", "FILM_AI_MODEL", "FILM_AI_RESEARCH_MODEL", "FILM_AI_WRITING_MODEL",
                 "FILM_AI_REVIEW_MODEL", "FILM_AI_HEAVY_MODEL", "ANTHROPIC_API_KEY"):
        monkeypatch.setattr(settings, name, "")
    monkeypatch.setattr(settings, "GEME_MODEL", "claude-opus-5")
    monkeypatch.setattr(settings, "FILM_AI_MAX_SEARCHES", 10)
    monkeypatch.setattr(settings, "FILM_AI_USE_LOGIN", False)
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)


# ------------------------------------------------------------------------ the request


def test_research_sends_the_search_tool_and_the_key_and_reads_everything_back(fake):
    # Thinking aloud, a search, then the answer (in two text blocks, as citations split it).
    server = fake(lambda body: reply([text("I'll look this film up."), *SEARCH, text('{"ok": '), text("true}")], searches=2))

    result = ask(claude(server))

    request = server.requests[0]
    headers = request["headers"]
    assert request["path"].endswith("/v1/messages")
    # The key goes as x-api-key or as a bearer token, depending on the SDK version.
    assert "test-key" in (headers.get("x-api-key"), headers.get("authorization", "").removeprefix("Bearer "))
    body = request["body"]
    assert body["model"] == "claude-haiku-5-5"
    assert body["system"] == "SYSTEM" and body["messages"] == [{"role": "user", "content": "USER"}]
    assert body["max_tokens"] == 500 + THINKING_HEADROOM  # room for the model to reason as well as answer
    assert body["tools"] == [{"type": "web_search_20250305", "name": "web_search", "max_uses": 10}]

    assert result.text == '{"ok": true}'  # the answer, not what it said before searching
    assert (result.input_tokens, result.output_tokens, result.searches) == (1000, 200, 2)
    assert result.cost_usd == pytest.approx(1000 * 0.10 / 1e6 + 200 * 0.50 / 1e6 + 2 * 0.01)
    assert result.model == "claude-haiku-5-5"
    assert result.meta["stop_reason"] == "end_turn" and result.meta["auth"] == "key" and "list prices" in result.meta["cost_basis"]


def test_the_search_cap_is_what_max_uses_says(fake):
    server = fake(lambda body: reply([text("{}")]))
    ask(claude(server, max_searches=4))
    assert server.bodies[0]["tools"] == [{"type": "web_search_20250305", "name": "web_search", "max_uses": 4}]


def test_writing_and_review_send_no_tools(fake):
    server = fake(lambda body: reply([text("{}")]))
    llm = claude(server)
    ask(llm, step="writing", search=False)
    ask(llm, step="review", search=False)
    assert len(server.bodies) == 2 and all("tools" not in b for b in server.bodies)


def test_with_no_search_the_answer_is_all_the_text(fake):
    result = ask(claude(fake(lambda body: reply([text('{"a": 1}')]))), search=False)
    assert result.text == '{"a": 1}' and result.searches == 0


def test_no_credentials_is_a_config_error_before_anything_is_sent(fake, monkeypatch):
    monkeypatch.setattr(film_llm, "anthropic_credentials", lambda: "")
    server = fake(lambda body: reply([text("{}")]))
    with pytest.raises(LLMError) as err:
        ask(claude(server, api_key=""))
    assert err.value.kind == "config" and "ant auth login" in err.value.message
    assert server.requests == []


# ------------------------------------------------------------ reasoning (Haiku 5.5 thinks by default)


def test_reasoning_tokens_are_reported(fake):
    server = fake(lambda body: reply([text("{}")], tokens=(500, 4000), thinking=3900))
    result = ask(claude(server), step="writing", search=False)
    assert result.meta["thinking_tokens"] == 3900
    # They are output tokens, so they are already in the count and the cost.
    assert result.output_tokens == 4000


def test_an_answer_cut_off_by_the_token_limit_says_so_not_just_no_json():
    """What the first real run showed: reasoning used the budget and the JSON stopped mid-way."""
    cut = '```json\n{\n  "generate": true,\n  "circles": {\n    "self": {\n      "anchor":'
    rec = {"meta": {"stop_reason": "max_tokens"}}
    with pytest.raises(fp.StageError) as err:
        fp._parse(rec, fp.parse_guide, cut)
    assert "token limit" in err.value.message and "reasoning" in err.value.message
    assert rec["error"] == str(err.value)
    # A finished answer that is simply wrong is not blamed on the limit.
    with pytest.raises(fp.StageError) as other:
        fp._parse({"meta": {"stop_reason": "end_turn"}}, fp.parse_guide, "no json here")
    assert "token limit" not in other.value.message
    # A refusal can't match a schema either, and says so.
    with pytest.raises(fp.StageError) as refused:
        fp._parse({"meta": {"stop_reason": "refusal"}}, fp.parse_guide, "I can't help with that.")
    assert "declined" in refused.value.message


# ------------------------------------- a schema holds the answer to its shape (structured outputs)


def test_a_schema_is_sent_for_the_answer_and_never_for_a_search(fake):
    schema = {"type": "object", "properties": {"ok": {"type": "boolean"}}, "required": ["ok"], "additionalProperties": False}
    server = fake(lambda body: reply([text('{"ok": true}')]))
    llm = claude(server)

    ask(llm, step="review", search=False, schema=schema)
    ask(llm, step="writing", search=False)
    assert server.bodies[0]["output_config"] == {"format": {"type": "json_schema", "schema": schema}}
    assert "output_config" not in server.bodies[1]

    # Web search always carries citations, which a schema can't be combined with: say so, send nothing.
    with pytest.raises(LLMError) as err:
        ask(llm, step="research", search=True, schema=schema)
    assert err.value.kind == "config" and "citations" in err.value.message
    assert len(server.requests) == 2


def test_an_effort_is_sent_beside_the_schema_and_none_leaves_the_models_default(fake):
    """Effort (Anthropic's output_config.effort) is how much a newer Claude model thinks: the control for cost."""
    schema = {"type": "object", "properties": {"ok": {"type": "boolean"}}, "required": ["ok"], "additionalProperties": False}
    server = fake(lambda body: reply([text('{"ok": true}')]))
    llm = claude(server)
    result = ask(llm, step="writing", search=False, schema=schema, effort="low")
    ask(llm, step="research", search=True, effort="medium")
    ask(llm, step="review", search=False)
    assert server.bodies[0]["output_config"] == {"format": {"type": "json_schema", "schema": schema}, "effort": "low"}
    assert server.bodies[1]["output_config"] == {"effort": "medium"}  # no schema with a search, but an effort is fine
    assert "output_config" not in server.bodies[2]
    assert result.meta["effort"] == "low"  # and the run log says what it ran at


def conforms(value, schema) -> bool:
    """The part of JSON Schema these schemas use: enough to say whether an answer fits one."""
    if "anyOf" in schema:
        return any(conforms(value, branch) for branch in schema["anyOf"])
    if "const" in schema:
        return value is schema["const"] or value == schema["const"] and type(value) is type(schema["const"])
    kind = schema["type"]
    if kind == "object":
        return (isinstance(value, dict) and set(schema["required"]) <= set(value)
                and set(value) <= set(schema["properties"])  # additionalProperties: false
                and all(conforms(value[k], schema["properties"][k]) for k in value))
    if kind == "array":
        return isinstance(value, list) and all(conforms(v, schema["items"]) for v in value)
    if "enum" in schema and value not in schema["enum"]:
        return False
    return {"string": str, "boolean": bool}[kind] is type(value)


def objects_in(schema):
    if isinstance(schema, dict):
        if schema.get("type") == "object":
            yield schema
        for part in schema.values():
            yield from objects_in(part)
    elif isinstance(schema, list):
        for part in schema:
            yield from objects_in(part)


def test_the_schemas_describe_what_the_parsers_read():
    circles = {d: {"anchor": "a", "shape": "notice", "reflect": "r?", "practice": "p.",
                   "examples": [{"slot": s, "text": f"If {s}, do it."} for s in fp.SLOTS[d]]} for d in fp.DIMS}
    guide = {"generate": True, "circles": circles}
    decline = {"generate": False, "reason": "flagged"}
    review = {"issues": [{"check": "safety", "where": "self practice", "problem": "p", "fix": "f"}]}

    for answer in (guide, decline):
        assert conforms(answer, fp.GUIDE_SCHEMA)
        assert fp.parse_guide(json.dumps(answer))["generate"] is answer["generate"]
    parsed = fp.parse_review(json.dumps(review))
    assert conforms(review, fp.REVIEW_SCHEMA) and parsed["issues"][0]["fix"] == "f"
    assert parsed["pass"] is False and parsed["issues"][0]["blocks"] is True  # worked out from the check, not given
    assert conforms({"issues": []}, fp.REVIEW_SCHEMA) and fp.parse_review('{"issues": []}')["pass"] is True

    # And they hold an answer to the doc's shape: no missing parts, no extra ones, no mixing the two.
    assert not conforms({k: v for k, v in guide.items() if k != "circles"}, fp.GUIDE_SCHEMA)
    assert not conforms({**guide, "extra": 1}, fp.GUIDE_SCHEMA)
    assert not conforms({**guide, "reason": "flagged"}, fp.GUIDE_SCHEMA)
    assert not conforms({"generate": False}, fp.GUIDE_SCHEMA)
    assert not conforms({"generate": False, "reason": "because"}, fp.GUIDE_SCHEMA)  # only the doc's two reasons
    wrong_slot = {**guide, "circles": {**circles, "self": {**circles["self"], "examples": [{"slot": "ask", "text": "If a, b."}]}}}
    assert not conforms(wrong_slot, fp.GUIDE_SCHEMA)  # a Self example can't take a Neighbor slot
    assert not conforms({}, fp.REVIEW_SCHEMA)
    assert not conforms({**review, "pass": True}, fp.REVIEW_SCHEMA)  # no verdict of its own to give
    assert not conforms({"issues": [{**review["issues"][0], "check": "whatever_it_likes"}]}, fp.REVIEW_SCHEMA)  # only named checks
    assert not conforms({"issues": [{k: v for k, v in review["issues"][0].items() if k != "check"}]}, fp.REVIEW_SCHEMA)


def test_every_object_in_the_schemas_is_closed_as_anthropic_requires():
    for schema in (fp.GUIDE_SCHEMA, fp.REVIEW_SCHEMA):
        objects = list(objects_in(schema))
        assert objects
        for obj in objects:
            assert obj["additionalProperties"] is False and obj["required"] == list(obj["properties"])


# ------------------------------------------------------------------ long search turns


def test_a_paused_search_turn_is_continued_and_every_request_is_counted(fake):
    def handler(body):
        if len(server.requests) == 1:
            return reply([text("Searching."), SEARCH[0]], stop_reason="pause_turn", tokens=(1000, 50), searches=1)
        return reply([text('{"ok": true}')], tokens=(3000, 200), searches=2)

    server = fake(handler)
    result = ask(claude(server))

    assert len(server.requests) == 2
    second = server.bodies[1]["messages"]
    assert [m["role"] for m in second] == ["user", "assistant"]
    assert [b["type"] for b in second[1]["content"]] == ["text", "server_tool_use"]  # sent back as it was
    assert result.text == '{"ok": true}' and result.meta["turns"] == 2
    assert (result.input_tokens, result.output_tokens, result.searches) == (4000, 250, 3)
    assert result.cost_usd == pytest.approx(4000 * 0.10 / 1e6 + 250 * 0.50 / 1e6 + 3 * 0.01)


def test_a_turn_that_keeps_pausing_stops_at_the_cap(fake):
    server = fake(lambda body: reply([text("Still searching."), SEARCH[0]], stop_reason="pause_turn"))
    result = ask(claude(server))
    assert len(server.requests) == MAX_CONTINUATIONS + 1 and result.meta["turns"] == MAX_CONTINUATIONS + 1


# ----------------------------------------------------------------------------- failures


@pytest.mark.parametrize("response, kind", [
    (error(401, "authentication_error", "invalid x-api-key"), "auth"),
    (error(403, "permission_error", "not allowed"), "auth"),
    (error(429, "rate_limit_error", "slow down"), "rate_limited"),
    (error(529, "overloaded_error", "Overloaded"), "rate_limited"),
    (error(400, "invalid_request_error", "Your credit balance is too low to access the Anthropic API."), "budget"),
    (error(500, "api_error", "internal error"), "http"),
])
def test_failures_are_named(fake, response, kind):
    with pytest.raises(LLMError) as err:
        ask(claude(fake(lambda body: response)))
    assert err.value.kind == kind


def test_a_strange_answer_is_named(fake):
    with pytest.raises(LLMError) as err:
        ask(claude(fake(lambda body: (200, {"unexpected": True}))))
    assert err.value.kind == "bad_response"


def test_a_refusal_to_search_says_why(fake):
    server = fake(lambda body: error(400, "invalid_request_error", "Web search is not enabled for this organization."))
    with pytest.raises(LLMError) as err:
        ask(claude(server))
    assert err.value.kind == "http" and "not enabled" in err.value.message


def test_a_slow_answer_is_a_timeout(fake):
    def slow(body):
        time.sleep(2.5)
        return reply([text("{}")])

    started = time.monotonic()
    with pytest.raises(LLMError) as err:
        ask(claude(fake(slow)), timeout=1.2)
    assert err.value.kind == "timeout" and time.monotonic() - started < 2.4


def test_a_dead_connection_is_named(fake):
    server = fake(lambda body: reply([text("{}")]))
    llm = claude(server, base_url="http://127.0.0.1:1")  # nothing listens there
    with pytest.raises(LLMError) as err:
        ask(llm)
    assert err.value.kind == "http" and "Could not reach Anthropic" in err.value.message


# --------------------------------------------------------------------------- what it costs


def test_cost_is_worked_out_from_list_prices():
    assert anthropic_price("claude-haiku-5-5") == (0.10, 0.50)
    assert anthropic_cost("claude-haiku-5-5", 100_000, 100_000, 0) == pytest.approx(0.01 + 0.05)
    # A Haiku 5.5 prompt past 100,000 tokens is priced higher, all of it: $0.50 in, $2.50 out.
    assert anthropic_cost("claude-haiku-5-5", 200_000, 0, 0) == pytest.approx(0.10)
    assert anthropic_cost("claude-haiku-5-5", 1_000_000, 1_000_000, 0) == pytest.approx(0.50 + 2.50)
    # With searches the reported input spans every pass of the search loop (141,303 tokens in a real
    # research turn), so it isn't one prompt's length: the standard price applies.
    assert anthropic_cost("claude-haiku-5-5", 141_303, 14_250, 6) == pytest.approx(141_303 * 0.10 / 1e6 + 14_250 * 0.50 / 1e6 + 0.06)
    # A dated id is the same model; each search is a cent.
    assert anthropic_cost("claude-haiku-4-5-20251001", 1_000_000, 1_000_000, 10) == pytest.approx(6.10)
    assert anthropic_cost("claude-opus-5", 1_000_000, 1_000_000, 0) == pytest.approx(30.0)


def test_a_model_not_in_the_table_has_no_cost_never_a_guess(fake):
    assert anthropic_cost("claude-unlisted", 10, 10, 1) is None
    result = ask(claude(fake(lambda body: reply([text("{}")], model="claude-unlisted"))), search=False)
    assert result.cost_usd is None and result.input_tokens == 1000


# ------------------------------------------------------------------- what the server is given


def test_the_server_gets_claude_when_it_has_a_key(monkeypatch):
    monkeypatch.setattr(settings, "ANTHROPIC_API_KEY", "anthropic-key")
    monkeypatch.setattr(settings, "FILM_AI_MAX_SEARCHES", 3)
    llm = film_llm.get_llm()
    assert llm.name == "anthropic" and llm.api_key == "anthropic-key" and llm.max_searches == 3


def test_an_ant_login_alone_never_gives_the_server_a_model(monkeypatch):
    """The login is the developer's own: for the command-line tool, not for whatever runs the site,
    unless FILM_AI_USE_LOGIN says otherwise (below)."""
    monkeypatch.setattr(film_llm, "anthropic_credentials", lambda: "login")
    monkeypatch.setattr(settings, "ENV", "development")
    assert film_llm.get_llm().name == "stub"
    monkeypatch.setattr(settings, "ENV", "production")
    assert film_llm.get_llm() is None


def test_a_development_server_can_use_your_login_when_asked(monkeypatch):
    monkeypatch.setattr(film_llm, "anthropic_credentials", lambda: "login")
    monkeypatch.setattr(settings, "ENV", "development")
    monkeypatch.setattr(settings, "FILM_AI_USE_LOGIN", True)
    monkeypatch.setattr(settings, "FILM_AI_MAX_SEARCHES", 4)
    llm = film_llm.get_llm()
    assert llm.name == "anthropic" and llm.api_key == "" and llm.max_searches == 4  # no key: the SDK finds the login


def test_the_login_switch_does_nothing_where_it_must_not(monkeypatch):
    monkeypatch.setattr(settings, "FILM_AI_USE_LOGIN", True)

    # A deployed server: the switch is ignored, whatever is on disk.
    monkeypatch.setattr(film_llm, "anthropic_credentials", lambda: "login")
    monkeypatch.setattr(settings, "ENV", "production")
    assert film_llm.get_llm() is None

    # Asked for, but there is no login to use: samples, never a failure.
    monkeypatch.setattr(film_llm, "anthropic_credentials", lambda: "")
    monkeypatch.setattr(settings, "ENV", "development")
    assert film_llm.get_llm().name == "stub"


def test_a_key_wins_over_the_login_switch(monkeypatch):
    monkeypatch.setattr(film_llm, "anthropic_credentials", lambda: "key")
    monkeypatch.setattr(settings, "ANTHROPIC_API_KEY", "the-key")
    monkeypatch.setattr(settings, "ENV", "development")
    monkeypatch.setattr(settings, "FILM_AI_USE_LOGIN", True)
    assert film_llm.get_llm().api_key == "the-key"


def test_anthropic_credentials_come_from_the_key_or_from_the_sdks_own_login(monkeypatch):
    monkeypatch.setattr(settings, "ANTHROPIC_API_KEY", "a-key")
    assert film_llm.anthropic_credentials() == "key"
    monkeypatch.setattr(settings, "ANTHROPIC_API_KEY", "")

    import anthropic.lib.credentials as sdk

    monkeypatch.setattr(sdk, "default_credentials", lambda: object())
    assert film_llm.anthropic_credentials() == "login"
    monkeypatch.setattr(sdk, "default_credentials", lambda: None)
    assert film_llm.anthropic_credentials() == ""

    def broken():
        raise RuntimeError("a profile that can't be read")

    monkeypatch.setattr(sdk, "default_credentials", broken)
    assert film_llm.anthropic_credentials() == ""


def test_models_come_from_settings_with_the_chat_model_as_the_fallback(monkeypatch):
    assert model_for("review") == settings.GEME_MODEL
    monkeypatch.setattr(settings, "FILM_AI_MODEL", "claude-sonnet-5-5")
    assert model_for("research") == "claude-sonnet-5-5" and model_for("review2") == "claude-sonnet-5-5"
    monkeypatch.setattr(settings, "FILM_AI_REVIEW_MODEL", "claude-haiku-5-5")
    assert model_for("review") == "claude-haiku-5-5" and model_for("writing") == "claude-sonnet-5-5"


# ------------------------------------------------- what leaves the server (TMDB's approval)


def test_only_what_tmdb_approved_ever_leaves_the_server_through_anthropic_too(fake, db):
    """A whole run through the real client, against a fake Anthropic that records every request.
    The film as TMDB gave it has a cast, genres, a poster and more. Title, year, director and a
    short overview may be sent. Nothing else of it may be, in any step."""
    brief = {
        "identity": {"title": "Paddington 2", "year": "2017", "director": "Paul King", "confidence": "high", "notes": ""},
        "format": "narrative", "ready_for_writing": True, "weight": "mild", "sources": [],
    }
    guide = {"generate": True,
             "circles": {d: {"anchor": "a", "shape": "notice", "reflect": "r?", "practice": "p.",
                             "examples": [{"slot": s, "text": f"If {s}, do {d}."} for s in fp.SLOTS[d]]} for d in fp.DIMS}}

    def handler(body):
        system = body["system"]
        data = brief if system.startswith("You are the research") else guide if system.startswith("You write") else {"issues": []}
        return reply([text(json.dumps(data))], searches=1 if "tools" in body else 0)

    server = fake(handler)
    ext = models.ExternalFilm(tmdb_id=1)
    db.add(ext)
    db.commit()
    tmdb_film = {
        "tmdb_id": 1, "title": "Paddington 2", "year": 2017, "director": "Paul King", "overview": "A bear in prison.",
        "cast": ["Ben Whishaw", "Hugh Grant"], "genres": ["Family", "Comedy"], "runtime": 104,
        "poster_url": "https://image.tmdb.org/poster.jpg", "still_url": "https://image.tmdb.org/still.jpg",
        "release_date": "2017-11-10", "adult": False, "us_rating": "PG",
    }
    status = asyncio.run(fp.start_or_resume(db, ext, tmdb_film, llm=claude(server), trigger="cli"))
    assert status == "published" and len(server.requests) == 3

    sent = server.bodies
    everything = json.dumps(sent)
    for forbidden in ("Ben Whishaw", "Hugh Grant", "Comedy", "image.tmdb.org", "2017-11-10", "104", "poster", "release_date"):
        assert forbidden not in everything, forbidden
    research = sent[0]["messages"][0]["content"]
    for allowed in ("Title: Paddington 2", "Year: 2017", "Director: Paul King", "Overview: A bear in prison."):
        assert allowed in research
    assert "tools" in sent[0] and "tools" not in sent[1] and "tools" not in sent[2]  # only research searches the web
    # Only the steps that don't search are held to a schema: writing to the guide's, review to the review's.
    assert "output_config" not in sent[0]
    assert sent[1]["output_config"]["format"]["schema"] == fp.GUIDE_SCHEMA
    assert sent[2]["output_config"]["format"]["schema"] == fp.REVIEW_SCHEMA
    # The run log carries what the steps cost, from list prices.
    run = db.query(models.FilmAiRun).one()
    assert run.searches == 1 and run.cost_usd is not None and run.cost_usd > 0.01
