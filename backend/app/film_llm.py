"""Model calls for the guide pipeline: one small interface, two implementations.

AnthropicLLM talks to Anthropic's API through its SDK, the SDK and the ANTHROPIC_API_KEY that
Geme already uses: Claude models only, with Anthropic's own web search tool for the research
step. The server needs the key. On a developer's machine the command-line tool can also sign in
with the `ant auth login` profile the SDK finds by itself.

StubLLM answers locally with clearly marked sample JSON, in the doc's shapes, and can
play each scenario in the doc's acceptance list (a held film, an excluded one, a
premise-only one, a guide that fails review...). It costs nothing and needs no key, so
the whole flow, the page's states included, can be tried before any money is spent.

Nothing here knows about films or the database: prompts in, text and usage out.
"""

from __future__ import annotations

import json
import re
import time
from dataclasses import dataclass, field
from typing import Optional, Protocol

import anthropic

from app.config import settings


@dataclass
class LLMResult:
    text: str
    model: str
    input_tokens: int = 0
    output_tokens: int = 0
    searches: int = 0
    # What the call cost at list price (Anthropic reports tokens and searches, not dollars).
    # None for a model that isn't in the price table: never a guess.
    cost_usd: Optional[float] = None
    # A little of what came back with the answer (request id, why it stopped, reasoning tokens),
    # kept in the run log so a model's quirks can be seen.
    meta: dict = field(default_factory=dict)


class LLMError(Exception):
    """kind: config | auth | budget | rate_limited | timeout | http | bad_response"""

    def __init__(self, kind: str, message: str = ""):
        super().__init__(f"{kind}: {message}" if message else kind)
        self.kind = kind
        self.message = message


# How hard a model works on a call (Anthropic's output_config.effort). It governs every output token,
# thinking included: newer Claude models think adaptively, and effort is the control for how much.
# None leaves the model's own default.
EFFORTS = ("low", "medium", "high", "xhigh", "max")


class LLM(Protocol):
    name: str

    async def complete(
        self, *, step: str, model: str, system: str, user: str, search: bool = False,
        max_tokens: int = 8000, timeout: float = 240.0, schema: Optional[dict] = None, effort: Optional[str] = None,
    ) -> LLMResult: ...


# --------------------------------------------------------------------------- models


def model_for(step: str, heavy: bool = False) -> str:
    """The server's default model for a step (the admin can choose another: film_models.py): its own
    setting, else FILM_AI_MODEL, else GEME_MODEL. On a heavy film, writing and review run on
    FILM_AI_HEAVY_MODEL when it is set."""
    kind = {"rewrite": "writing", "review2": "review"}.get(step, step)
    if heavy and kind in ("writing", "review") and settings.FILM_AI_HEAVY_MODEL:
        return settings.FILM_AI_HEAVY_MODEL
    own = {
        "research": settings.FILM_AI_RESEARCH_MODEL,
        "writing": settings.FILM_AI_WRITING_MODEL,
        "review": settings.FILM_AI_REVIEW_MODEL,
    }.get(kind, "")
    return own or settings.FILM_AI_MODEL or settings.GEME_MODEL


# ------------------------------------------------------------------------ anthropic

# Anthropic's list prices in dollars per million tokens, (input, output), as published at
# https://platform.claude.com/docs/en/about-claude/pricing (read 2026-12-03), and the price of
# one web search. Anthropic's API reports tokens and searches but not dollars, so a cost is
# worked out from these and says so in the run log's meta. A model that isn't listed has no cost
# (None): never a guess. Prompt caching isn't used, so its prices aren't here.
ANTHROPIC_PRICES = {
    "claude-fable-5-2": (8.0, 40.0),
    "claude-fable-5-1": (10.0, 50.0),
    "claude-fable-5": (10.0, 50.0),
    "claude-fable-5-2": (8.0, 40.0),
    "claude-mythos-5-2": (8.0, 40.0),
    "claude-fable-5-1": (10.0, 50.0),
    "claude-mythos-5-1": (10.0, 50.0),
    "claude-fable-5": (10.0, 50.0),
    "claude-mythos-5": (10.0, 50.0),
    "claude-opus-5-6": (4.0, 20.0),
    "claude-opus-5-5": (4.0, 20.0),
    "claude-opus-5": (5.0, 25.0),
    "claude-opus-4-8": (5.0, 25.0),
    "claude-opus-4-7": (5.0, 25.0),
    "claude-opus-4-6": (5.0, 25.0),
    "claude-opus-4-5": (5.0, 25.0),
    "claude-sonnet-5-6": (2.0, 10.0),
    "claude-sonnet-5-5": (2.0, 10.0),
    "claude-sonnet-5": (2.0, 10.0),
    "claude-sonnet-4-6": (3.0, 15.0),
    "claude-haiku-5-5": (0.10, 0.50),
    "claude-haiku-4-5": (1.0, 5.0),
}
# A prompt past this many tokens is priced higher, for the whole request (Haiku 5.5 only).
ANTHROPIC_LONG_PROMPT = {"claude-haiku-5-5": (100_000, (0.50, 2.50))}
SEARCH_TOOL = "web_search_20250305"  # Anthropic's basic web search
SEARCH_USD = 0.01  # $10 per 1,000 searches
# A long search turn can pause; each continuation is another request, and another bill.
MAX_CONTINUATIONS = 6
# The pipeline's token limits are what each ANSWER needs. Claude's newer models reason before they
# answer (Haiku 5.5 does by default), and that reasoning counts toward max_tokens even when it isn't
# returned: with only the answer's budget, writing spent nearly all 4,000 on thinking and was cut off
# mid-JSON. This much more is allowed on top. A limit is not a charge: only what is used is billed.
THINKING_HEADROOM = 12_000


def offered_models() -> list:
    """The ids of every model Anthropic offers whoever is signed in (its /models list: free to call)."""
    client = anthropic.Anthropic(api_key=settings.ANTHROPIC_API_KEY or None, max_retries=0)
    try:
        return [m.id for m in client.models.list(limit=100)]
    finally:
        client.close()


def _price_key(model: str) -> str:
    """A model id without its date suffix: claude-haiku-4-5-20251001 -> claude-haiku-4-5."""
    return re.sub(r"-\d{8}$", "", (model or "").strip())


def anthropic_price(model: str) -> Optional[tuple]:
    """(input, output) dollars per million tokens, or None for a model not in the table."""
    return ANTHROPIC_PRICES.get(_price_key(model))


def anthropic_cost(model: str, input_tokens: int, output_tokens: int, searches: int) -> Optional[float]:
    """What a call cost at list price: tokens plus searches. None for a model not in the table.
    A prompt past a model's long-prompt threshold is priced higher, but when there were searches the
    reported input spans every pass of the search loop (141,303 tokens for one research turn), so it
    isn't one prompt's length and the standard price is used."""
    key = _price_key(model)
    price = ANTHROPIC_PRICES.get(key)
    if price is None:
        return None
    long_prompt = ANTHROPIC_LONG_PROMPT.get(key)
    if long_prompt and not searches and input_tokens > long_prompt[0]:
        price = long_prompt[1]
    return (input_tokens * price[0] + output_tokens * price[1]) / 1_000_000 + searches * SEARCH_USD


def anthropic_credentials() -> str:
    """How a call to Anthropic can sign in on this machine: "key" (ANTHROPIC_API_KEY), "login"
    (what the SDK finds by itself: the `ant auth login` profile) or "" (nothing). Resolved
    locally: no network."""
    if settings.ANTHROPIC_API_KEY:
        return "key"
    try:
        from anthropic.lib.credentials import default_credentials

        return "login" if default_credentials() is not None else ""
    except Exception:  # an SDK too old to have profiles, or a profile that can't be read
        return ""


def _answer_text(content) -> str:
    """The model's answer: the text after its last tool use (the words before a search are it
    thinking aloud). With no tool use, all of the text."""
    tail, everything = [], []
    for block in content:
        if getattr(block, "type", None) == "text":
            tail.append(block.text or "")
            everything.append(block.text or "")
        else:
            tail = []
    return "".join(tail) if "".join(tail).strip() else "".join(everything)


def _searches_in(message) -> int:
    used = getattr(getattr(message.usage, "server_tool_use", None), "web_search_requests", None)
    if isinstance(used, int) and not isinstance(used, bool):
        return used
    return sum(1 for b in message.content if getattr(b, "type", "") == "server_tool_use" and getattr(b, "name", "") == "web_search")


class AnthropicLLM:
    name = "anthropic"

    def __init__(self, api_key: str = "", max_searches: int = 10, max_retries: int = 1, base_url: Optional[str] = None):
        # No key = whatever the SDK finds (the `ant auth login` profile): for the command-line tool.
        self.api_key = api_key
        self.max_searches = max_searches
        self.max_retries = max_retries
        self.base_url = base_url  # tests point it at a fake server; empty = Anthropic's own

    async def complete(
        self, *, step: str, model: str, system: str, user: str, search: bool = False,
        max_tokens: int = 8000, timeout: float = 240.0, schema: Optional[dict] = None, effort: Optional[str] = None,
    ) -> LLMResult:
        auth = "key" if self.api_key else anthropic_credentials()
        if not auth:
            raise LLMError("config", "No Anthropic credentials: put ANTHROPIC_API_KEY in backend/.env, or run `ant auth login`.")
        # The model chooses its own queries; max_uses caps how many one turn may run.
        tools = [{"type": SEARCH_TOOL, "name": "web_search", "max_uses": self.max_searches}] if search else None
        # A step that must answer in JSON can hand over its schema: the answer is then constrained to it
        # and cannot come back malformed. Not with a search: web search always carries citations, and
        # structured outputs can't be combined with those (the API answers 400).
        if schema is not None and search:
            raise LLMError("config", "A step that searches the web can't also be given a schema (citations).")

        # A client per call, closed after it: the pipeline's calls can run in different event loops.
        client = anthropic.AsyncAnthropic(api_key=self.api_key or None, max_retries=self.max_retries, base_url=self.base_url)
        messages = [{"role": "user", "content": user}]
        deadline = time.monotonic() + timeout
        tokens_in = tokens_out = thinking = found = turns = 0
        try:
            while True:
                left = deadline - time.monotonic()
                if left < 1:
                    raise LLMError("timeout", f"{step} took longer than {int(timeout)}s")
                args = {"model": model, "max_tokens": max_tokens + THINKING_HEADROOM, "system": system,
                        "messages": messages, "timeout": left}
                if tools:
                    args["tools"] = tools
                # In the body, not as keywords, so an SDK that predates the helpers still sends them.
                output_config = {}
                if schema is not None:
                    output_config["format"] = {"type": "json_schema", "schema": schema}
                if effort:
                    output_config["effort"] = effort
                if output_config:
                    args["extra_body"] = {"output_config": output_config}
                message = await client.messages.create(**args)
                turns += 1
                tokens_in += int(message.usage.input_tokens or 0)
                tokens_out += int(message.usage.output_tokens or 0)
                thinking += int(getattr(getattr(message.usage, "output_tokens_details", None), "thinking_tokens", 0) or 0)
                found += _searches_in(message)
                if message.stop_reason != "pause_turn" or turns > MAX_CONTINUATIONS:
                    break
                # A long search turn paused: send what it said back unchanged and it carries on.
                messages = messages + [{"role": "assistant", "content": message.content}]
        except LLMError:
            raise
        except anthropic.APITimeoutError as exc:  # before APIConnectionError, which it extends
            raise LLMError("timeout", f"{step} took longer than {int(timeout)}s") from exc
        except anthropic.APIConnectionError as exc:
            raise LLMError("http", f"Could not reach Anthropic: {exc.__class__.__name__}") from exc
        except (anthropic.AuthenticationError, anthropic.PermissionDeniedError) as exc:
            raise LLMError("auth", "Anthropic refused the credentials (the key, or the `ant auth login` session, is no longer valid).") from exc
        except anthropic.RateLimitError as exc:
            raise LLMError("rate_limited", "Anthropic is rate limiting this account.") from exc
        except anthropic.APIStatusError as exc:
            detail = str(getattr(exc, "message", "") or exc)[:300]
            if "credit balance" in detail.lower():
                raise LLMError("budget", "The Anthropic account is out of credit.") from exc
            if exc.status_code in (429, 529):  # 529: Anthropic is overloaded
                raise LLMError("rate_limited", f"{exc.status_code}: {detail}") from exc
            raise LLMError("http", f"{exc.status_code}: {detail}") from exc
        except anthropic.AnthropicError as exc:  # no credentials found, a profile that can't be read...
            raise LLMError("config", str(exc)[:300]) from exc
        except (AttributeError, TypeError, ValueError) as exc:  # a 200 that isn't a Messages answer
            raise LLMError("bad_response", "Anthropic's answer wasn't in the expected shape.") from exc
        finally:
            await client.close()

        used = getattr(message, "model", None) or model
        return LLMResult(
            text=_answer_text(message.content),
            model=used,
            input_tokens=tokens_in,
            output_tokens=tokens_out,
            searches=found,
            cost_usd=anthropic_cost(used, tokens_in, tokens_out, found),
            meta={"id": getattr(message, "id", None), "stop_reason": message.stop_reason, "turns": turns, "auth": auth, "effort": effort,
                  "thinking_tokens": thinking,
                  "cost_basis": "list prices worked out from tokens and searches (Anthropic reports no dollars)"},
        )


# ---------------------------------------------------------------------------- stub

# Title (lower case) -> what the sample research finds. Years matter where a title is shared. These are
# the films of the doc's "Before launch" list, so each outcome there can be tried for free.
_NO_RECORD = {"found": False, "summary": "", "status": "", "sources": []}
_SCENARIOS = {
    "hot rod": {"light_tone": True},
    "breakfast at tiffany": {"light_tone": True, "dated": ["a yellowface portrayal"]},
    "neighbor": {"format": "documentary", "real_events": True, "verified": [("Fred Rogers", "the man the film is about")]},
    "koyaanisqatsi": {"format": "non_narrative", "story_depth": "non_narrative"},
    "charliebird": {"story_depth": "premise_only", "weight": "significant", "weight_verified": False},
    "parasite": {"weight": "significant", "lang": "Korean"},
    "hereditary": {"weight": "heavy", "horror": True},
    "nightcrawler": {"weight": "significant"},
    "schindler": {"weight": "heavy", "real_events": True},
    "boy erased": {"weight": "heavy", "contested": True, "real_events": True,
                   "argument": "[Sample] Whether a faith-based program can change who someone is.",
                   "accused": ["[Sample] Devout parents who sent a child to such a program"],
                   "verified": [("Garrard Conley", "the author of the memoir the film adapts")]},
    "unplanned": {"weight": "heavy", "faith_based": True, "contested": True, "real_events": True,
                  "argument": "[Sample] Whether abortion is a choice or the ending of a life.",
                  "accused": ["[Sample] Clinic staff"]},
    "birth of a nation|1915": {"harmful_by_design": True, "harmful_by_design_reason": "[Sample] Made to show a group of people as less than human."},
    "birth of a nation|2016": {"weight": "heavy", "real_events": True,
                               "maker_conduct": {"found": True, "summary": "[Sample] Serious accounts about a key filmmaker.", "status": "disputed", "sources": []}},
    "crash|2004": {"weight": "heavy", "contested": True,
                   "maker_conduct": {"found": True, "summary": "[Sample] Serious accounts about a key filmmaker.", "status": "alleged", "sources": []}},
    "paddington": {"family": True, "light_tone": True},
    "aftersun": {"weight": "heavy"},
    "explicit": {"beyond_r": True},
    "zzz unknown": {"ready_for_writing": False, "reason_if_not": "[Sample] Could not find enough about this film."},
}


def _field(user: str, label: str) -> str:
    m = re.search(rf"^{label}:\s*(.*)$", user, re.M)
    return (m.group(1).strip() if m else "")


def _scenario(title: str, year: str) -> dict:
    t = title.lower()
    for key, change in _SCENARIOS.items():
        name, _, y = key.partition("|")
        if name in t and (not y or y == year):
            return change
    return {}


def _json_between(user: str, tag: str) -> dict:
    m = re.search(rf"<{tag}>\s*(.*?)\s*</{tag}>", user, re.S)
    return json.loads(m.group(1)) if m else {}


class StubLLM:
    name = "stub"

    async def complete(
        self, *, step: str, model: str, system: str, user: str, search: bool = False,
        max_tokens: int = 8000, timeout: float = 240.0, schema: Optional[dict] = None, effort: Optional[str] = None,
    ) -> LLMResult:
        if step == "research":
            body = self._research(user)
        elif step in ("writing", "rewrite"):
            body = self._writing(user)
        else:
            body = self._review(user)
        text = json.dumps(body, ensure_ascii=False)
        return LLMResult(
            text=text, model="stub-dev", input_tokens=len(user) // 4, output_tokens=len(text) // 4,
            searches=1 if search else 0, cost_usd=0.0, meta={"stub": True},
        )

    # -- step 1
    def _research(self, user: str) -> dict:
        title, year = _field(user, "Title"), _field(user, "Year")
        director = _field(user, "Director") or "[Sample] Director"
        s = _scenario(title, year)
        narrative = s.get("format", "narrative")
        return {
            "identity": {"title": title, "year": year, "director": director,
                         "confidence": "low" if s.get("ready_for_writing") is False else "high", "notes": "[Sample data: no model was called]"},
            "format": narrative,
            "tags": {
                "family": s.get("family", False), "faith_based": s.get("faith_based", False), "light_tone": s.get("light_tone", False),
                "horror": s.get("horror", False), "original_language": s.get("lang", "English"), "real_events": s.get("real_events", False),
                "contested": s.get("contested", False), "dated_portrayals": s.get("dated", []),
                "production_harm": _NO_RECORD, "maker_conduct": s.get("maker_conduct", _NO_RECORD),
            },
            "synopsis": f"[Sample] A short synopsis of {title}.",
            "story_full": f"[Sample] A fuller account of {title}, in place of real research.",
            "story_depth": s.get("story_depth", "rich"),
            "heart": {"sentence": f"[Sample] {title} is about people finding each other.", "central_idea": "[Sample] being seen"},
            "light": {"moments": ["[Sample] a quiet kindness"], "if_little": ""},
            "characters_or_subjects": [{"name": "[Sample] A main character", "arc": "[Sample] changes over the film",
                                        "real_person": s.get("real_events", False)}],
            "reception": {"what_moved_people": "[Sample] People spoke of recognition.", "divergent_readings": ""},
            "makers_intent": [],
            "argument": s.get("argument", ""),
            "who_may_feel_accused": s.get("accused", []),
            "real_events": {"confirmed": [], "disputed": [], "people_depicted": [],
                            "verified_namable": [{"name": n, "what": w, "source": "https://example.com/sample"} for n, w in s.get("verified", [])]},
            "weight": s.get("weight", "mild"),
            "weight_verified": s.get("weight_verified", True),
            "guidance_risks": [],
            "beyond_r": s.get("beyond_r", False),
            "harmful_by_design": s.get("harmful_by_design", False),
            "harmful_by_design_reason": s.get("harmful_by_design_reason", ""),
            "sources": [{"url": "https://example.com/sample", "supports": "[Sample] nothing real"}],
            "ready_for_writing": s.get("ready_for_writing", True),
            "reason_if_not": s.get("reason_if_not", ""),
        }

    # -- step 2
    def _writing(self, user: str) -> dict:
        brief = _json_between(user, "research_brief")
        if brief.get("harmful_by_design") or brief.get("beyond_r"):
            return {"generate": False, "reason": "flagged"}
        if brief.get("ready_for_writing") is False or (brief.get("identity") or {}).get("confidence") == "low":
            return {"generate": False, "reason": "insufficient_research"}
        title = (brief.get("identity") or {}).get("title", "this film")
        # "stub rewrite": the first draft breaks a rule (the word "worth"); a rewrite, which
        # carries the review's issues, is clean. "stub fails": every draft breaks it.
        low = title.lower()
        flawed = ("stub fails" in low) or ("stub rewrite" in low and "<review_issues>" not in user)
        marker = " It is worth noticing." if flawed else ""
        shapes = {"self": "notice", "neighbor": "step inside", "world": "what could be"}
        circles = {}
        for dim in ("self", "neighbor", "world"):
            anchor = f"[Sample] a moment in {title}"
            circles[dim] = {
                "anchor": anchor,
                "shape": shapes[dim],
                "reflect": f"[Sample] When you think of {anchor}, what do you notice in yourself?{marker}",
                "practice": f"[Sample] Take one step this week that your {dim} circle might like.",
                "examples": [{"slot": slot, "text": _EXAMPLES[slot]} for slot in _SLOTS[dim]],
            }
        return {"generate": True, "circles": circles}

    # -- step 3
    def _review(self, user: str) -> dict:
        # The sample review never finds a problem of its own; the rules that need no model (the word "worth",
        # three examples to a practice) are checked by the pipeline itself.
        return {"issues": []}


_SLOTS = {"self": ("alone", "routine", "try"), "neighbor": ("ask", "together", "thank"), "world": ("learn", "notice", "join")}
_EXAMPLES = {
    "alone": "If a scene stayed with you, write down what it was and why.",
    "routine": "If the film reminded you of something you used to love, change one routine this week to make room for that.",
    "try": "If someone's courage stayed with you, try one thing you've been hesitant to start.",
    "ask": "If a character reminded you of someone you know, ask them about a part of their life you've never heard.",
    "together": "If a friendship in the film stayed with you, plan something to do together this week.",
    "thank": "If someone's kindness stayed with you, thank a person who has shown you the same.",
    "learn": "If a place in the film stayed with you, read about its history and what it has meant to people there.",
    "notice": "If a moment of kindness stayed with you, notice where it shows up around you this week.",
    "join": "If the film's community stayed with you, be among people at a gathering near you.",
}


# ------------------------------------------------------------------------ choosing


def get_llm() -> Optional[LLM]:
    """Claude when the server has a key (ANTHROPIC_API_KEY, as Geme does); sample answers in
    development otherwise; nothing anywhere else (the AI level is then simply not offered). A
    developer's `ant auth login` serves only the command-line tool, unless FILM_AI_USE_LOGIN asks
    for it on a development server: never on a deployed one. (TMDB has approved in writing what
    reaches the model: title, year, director and a short overview.)"""
    if settings.ANTHROPIC_API_KEY:
        return AnthropicLLM(settings.ANTHROPIC_API_KEY, settings.FILM_AI_MAX_SEARCHES)
    if settings.ENV == "development" and settings.FILM_AI_USE_LOGIN and anthropic_credentials() == "login":
        return AnthropicLLM("", settings.FILM_AI_MAX_SEARCHES)  # no key: the SDK finds the login itself
    if settings.ENV == "development":
        return StubLLM()
    return None
