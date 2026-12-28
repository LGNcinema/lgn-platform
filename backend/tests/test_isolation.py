"""A developer's machine must never leak into the tests: no key, no `ant auth login`, no chosen model.
Without this, a test that starts a film's AI job would make real, paid model calls (it did, once: a
FILM_AI_USE_LOGIN line in backend/.env was enough)."""

import anthropic
import pytest

from app.config import settings


def test_a_developers_env_file_never_reaches_a_test():
    assert settings.FILM_AI_USE_LOGIN is False
    assert settings.ANTHROPIC_API_KEY == "" and settings.RESEND_API_KEY == ""
    assert settings.FILM_AI_MODEL == "" and settings.FILM_AI_RESEARCH_MODEL == ""
    assert settings.FILM_AI_WRITING_MODEL == "" and settings.FILM_AI_REVIEW_MODEL == ""


def test_a_test_cannot_reach_the_real_anthropic():
    with pytest.raises(AssertionError, match="real Anthropic"):
        anthropic.AsyncAnthropic(api_key="a-key")
    with pytest.raises(AssertionError, match="real Anthropic"):
        anthropic.Anthropic(api_key="a-key")
    # A fake server on this machine is what tests are for.
    anthropic.AsyncAnthropic(api_key="a-key", base_url="http://127.0.0.1:9")
