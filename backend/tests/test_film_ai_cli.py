"""The command-line tool's setup check and model list (no network: Anthropic is faked)."""

import anthropic
import pytest

from app import film_ai_cli, film_llm
from app.config import settings

CLAUDE = [{"id": "claude-opus-5"}, {"id": "claude-haiku-5-5"}, {"id": "claude-haiku-4-5-20251001"}, {"id": "claude-unlisted"}]


@pytest.fixture(autouse=True)
def blank_settings(monkeypatch):
    """Every test starts with no key, no model chosen and no TMDB credential."""
    for name in ("ANTHROPIC_API_KEY", "FILM_AI_MODEL", "FILM_AI_RESEARCH_MODEL", "FILM_AI_WRITING_MODEL",
                 "FILM_AI_REVIEW_MODEL", "TMDB_READ_ACCESS_TOKEN", "FILM_ALERT_EMAILS"):
        monkeypatch.setattr(settings, name, "")
    monkeypatch.setattr(settings, "FILM_AI_USE_LOGIN", False)


def signed_in(monkeypatch, how="login", offered=CLAUDE):
    """How Anthropic would sign in, and what it then lists. Returns the list of listing calls."""
    monkeypatch.setattr(film_llm, "anthropic_credentials", lambda: how)
    calls = []

    def fetch():
        calls.append(1)
        if isinstance(offered, Exception):
            raise offered
        return offered

    monkeypatch.setattr(film_ai_cli, "fetch_models", fetch)
    return calls


def lines(out):
    return out.splitlines()


# ------------------------------------------------------------------------------ models


def test_models_are_listed_cheapest_first_from_the_price_table(monkeypatch, capsys):
    signed_in(monkeypatch)
    film_ai_cli.main(["models", "claude"])
    out = capsys.readouterr().out

    listed = [row.split()[0] for row in lines(out) if row.strip().startswith("claude-")]
    assert listed == ["claude-haiku-5-5", "claude-haiku-4-5-20251001", "claude-opus-5", "claude-unlisted"]
    assert next(r for r in lines(out) if "claude-haiku-5-5" in r).split()[-2:] == ["0.10", "0.50"]
    assert next(r for r in lines(out) if "claude-haiku-4-5-2" in r).split()[-2:] == ["1.00", "5.00"]  # a dated id is the same model
    assert next(r for r in lines(out) if "claude-opus-5" in r).split()[-2:] == ["5.00", "25.00"]
    assert "?" in next(r for r in lines(out) if "claude-unlisted" in r)  # no price known: said, not guessed
    assert "$0.01 a search" in out


def test_the_filter_narrows_the_list(monkeypatch, capsys):
    signed_in(monkeypatch)
    film_ai_cli.main(["models", "haiku"])
    out = capsys.readouterr().out
    assert "2 models matching 'haiku'" in out and "claude-opus-5" not in out


def test_models_without_a_sign_in_say_how_to_get_one(monkeypatch):
    calls = signed_in(monkeypatch, how="")
    with pytest.raises(SystemExit) as stopped:
        film_ai_cli.main(["models"])
    assert "ant auth login" in str(stopped.value) and calls == []


# ------------------------------------------------------------------------------ doctor


def test_doctor_with_a_sign_in_is_ready_and_shows_what_each_model_costs(monkeypatch, capsys):
    monkeypatch.setattr(settings, "FILM_AI_MODEL", "claude-haiku-5-5")
    signed_in(monkeypatch)
    film_ai_cli.main(["doctor"])
    out = capsys.readouterr().out

    assert "ant auth login" in next(r for r in lines(out) if "Anthropic sign-in" in r)
    assert out.count("$0.10 in / $0.50 out per million tokens") == 3
    assert "reachable, signed in, 4 models offered" in out
    assert "up to 10 searches" in out
    assert "MISSING" not in out and "Ready." in out
    assert "Anthropic SDK" in out


def server_row(capsys):
    return next(r for r in lines(capsys.readouterr().out) if r.split()[1:2] == ["server"])


def test_doctor_says_how_the_server_will_sign_in(monkeypatch, capsys):
    monkeypatch.setattr(settings, "FILM_AI_MODEL", "claude-haiku-5-5")

    # A login alone is not enough for the server: samples, and how to change that.
    signed_in(monkeypatch, how="login")
    film_ai_cli.main(["doctor"])
    row = server_row(capsys)
    assert row.split()[0] == "note" and "samples" in row and "FILM_AI_USE_LOGIN=true" in row and "Docker" in row

    # Asked for on a development machine: the login is used.
    monkeypatch.setattr(settings, "FILM_AI_USE_LOGIN", True)
    film_ai_cli.main(["doctor"])
    row = server_row(capsys)
    assert row.split()[0] == "ok" and "signs in with your `ant auth login`" in row

    # The switch does nothing outside development.
    monkeypatch.setattr(settings, "ENV", "production")
    film_ai_cli.main(["doctor"])
    assert server_row(capsys).split()[0] == "note"
    monkeypatch.setattr(settings, "ENV", "development")

    # A key is what a deployed server uses, and it wins.
    monkeypatch.setattr(settings, "ANTHROPIC_API_KEY", "a-key")
    signed_in(monkeypatch, how="key")
    film_ai_cli.main(["doctor"])
    row = server_row(capsys)
    assert row.split()[0] == "ok" and "real jobs" in row


def test_doctor_with_nothing_to_sign_in_with(monkeypatch, capsys):
    calls = signed_in(monkeypatch, how="")
    film_ai_cli.main(["doctor"])
    out = capsys.readouterr().out
    assert next(r for r in lines(out) if "Anthropic sign-in" in r).split()[0] == "MISSING"
    assert "ant auth login" in out and "ANTHROPIC_API_KEY" in out and "Not ready" in out
    assert calls == []


def test_doctor_warns_that_unchosen_models_fall_back_to_the_chat_model(monkeypatch, capsys):
    signed_in(monkeypatch)
    film_ai_cli.main(["doctor"])
    out = capsys.readouterr().out
    assert "GEME_MODEL" in out and "FILM_AI_MODEL" in out
    assert out.count("the fallback, GEME_MODEL") == 3

    # Once a model is chosen the warning goes away.
    monkeypatch.setattr(settings, "FILM_AI_MODEL", "claude-haiku-5-5")
    film_ai_cli.main(["doctor"])
    out = capsys.readouterr().out
    assert "the fallback" not in out
    assert out.count("claude-haiku-5-5") == 3


def test_doctor_flags_a_model_that_is_not_offered(monkeypatch, capsys):
    monkeypatch.setattr(settings, "FILM_AI_RESEARCH_MODEL", "claude-typo")
    monkeypatch.setattr(settings, "FILM_AI_WRITING_MODEL", "claude-haiku-4-5")  # no date: still accepted
    monkeypatch.setattr(settings, "FILM_AI_REVIEW_MODEL", "claude-haiku-5-5")
    signed_in(monkeypatch)
    film_ai_cli.main(["doctor"])
    out = capsys.readouterr().out
    bad = [r for r in lines(out) if r.strip().startswith("MISSING")]
    assert len(bad) == 1 and "research model" in bad[0] and "claude-typo" in bad[0]
    assert "Not ready" in out


def test_doctor_says_when_anthropic_refuses_the_sign_in(monkeypatch, capsys):
    class Refused(anthropic.AuthenticationError):
        def __init__(self):  # the SDK's own constructor wants an HTTP response
            Exception.__init__(self, "refused")

    monkeypatch.setattr(settings, "FILM_AI_MODEL", "claude-haiku-5-5")
    signed_in(monkeypatch, offered=Refused())
    film_ai_cli.main(["doctor"])
    row = next(r for r in lines(capsys.readouterr().out) if r.strip().startswith("MISSING"))
    assert "ant auth login" in row and "refused" in row


def test_doctor_says_when_anthropic_cannot_be_reached_or_answers_with_an_error(monkeypatch, capsys):
    class Unreachable(anthropic.APIConnectionError):
        def __init__(self):
            Exception.__init__(self, "down")

    class Broken(anthropic.APIStatusError):
        status_code = 500

        def __init__(self):
            Exception.__init__(self, "broken")

    monkeypatch.setattr(settings, "FILM_AI_MODEL", "claude-haiku-5-5")
    signed_in(monkeypatch, offered=Unreachable())
    film_ai_cli.main(["doctor"])
    assert "can't reach api.anthropic.com (Unreachable)" in capsys.readouterr().out
    signed_in(monkeypatch, offered=Broken())
    film_ai_cli.main(["doctor"])
    assert "answered HTTP 500" in capsys.readouterr().out


# ------------------------------------------------------------------------ choosing a model


def test_a_run_never_quietly_answers_with_samples(monkeypatch):
    signed_in(monkeypatch, how="")
    with pytest.raises(SystemExit) as stopped:
        film_ai_cli.pick_llm(stub=False)
    assert "No Anthropic credentials" in str(stopped.value) and "--stub" in str(stopped.value)


def test_a_run_uses_the_key_or_the_login_and_stub_asks_for_neither(monkeypatch):
    monkeypatch.setattr(settings, "FILM_AI_MAX_SEARCHES", 4)
    signed_in(monkeypatch, how="login")
    llm = film_ai_cli.pick_llm(stub=False)
    assert llm.name == "anthropic" and llm.api_key == "" and llm.max_searches == 4  # the SDK finds the login itself
    monkeypatch.setattr(settings, "ANTHROPIC_API_KEY", "a-key")
    assert film_ai_cli.pick_llm(stub=False).api_key == "a-key"
    signed_in(monkeypatch, how="")
    assert film_ai_cli.pick_llm(stub=True).name == "stub"


def test_the_tmdb_lock_stops_a_real_run_until_approval_is_recorded(monkeypatch):
    signed_in(monkeypatch, how="key")
    monkeypatch.setattr(settings, "TMDB_READ_ACCESS_TOKEN", "token")
    monkeypatch.setattr(settings, "FILM_AI_ALLOW_WITH_TMDB", False)
    with pytest.raises(SystemExit) as stopped:
        film_ai_cli.pick_llm(stub=False)
    assert "FILM_AI_ALLOW_WITH_TMDB" in str(stopped.value)
    monkeypatch.setattr(settings, "FILM_AI_ALLOW_WITH_TMDB", True)
    assert film_ai_cli.pick_llm(stub=False).name == "anthropic"
