"""The pre-launch password gate: the whole public site behind one shared
password until the public launch, then open to everyone on its own.

It closes the API, not just the page: this repository is public, so a gate
that only hid the screen could be read around. Every ``/api`` request needs
the gate's cookie except the gate's own endpoint and the admin's, which has
its own password (an admin login also sets the cookie, so the admin's
Preview tab -- the real page in an iframe -- keeps working), and the
published stories and photos (below).

* ``SITE_PASSWORD`` (environment) switches it on. Empty: no gate (local
  development, and any deploy that hasn't set it).
* ``PUBLIC_LAUNCH`` is when it switches itself off, with no deploy.

The cookie is an HMAC-signed expiry, like the admin token (app/auth.py), keyed
from SITE_PASSWORD: changing the password locks out everyone who used the old
one. Stdlib only.

Retire after launch: delete this module, its middleware and endpoints in
main.py, SiteGate in the frontend, and SITE_PASSWORD on Vercel.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import re
from datetime import datetime, timezone

from app.config import settings

# Midnight on Sunday 10 January 2027 in Anaheim (PST, UTC-8).
PUBLIC_LAUNCH = datetime(2027, 1, 10, 8, 0, tzinfo=timezone.utc)

COOKIE_NAME = "lgn_site"
# The gate's endpoint and the admin's are reachable without the cookie.
OPEN_PATHS = ("/api/site-access", "/api/admin/")
# Reading published stories and their photos is open too (Justin, 2026-12):
# a gated response can't be kept at Vercel's CDN (it would hand it to anyone,
# skipping the check), so behind the gate every story and picture came from
# Neon on every view and the home page was slow. These would be public on
# 10 January anyway, and the site's pages still need the pass. GET only.
OPEN_READS = re.compile(
    r"/api/(capsules(/(\d+|active|upcoming))?|capsule-photos/\d+|storyboard/photos/\d+)"
)


def _password() -> str:
    return (settings.SITE_PASSWORD or "").strip()


def is_active(now: datetime | None = None) -> bool:
    """True while the site is gated: a password is set and launch hasn't come."""
    return bool(_password()) and (now or datetime.now(timezone.utc)) < PUBLIC_LAUNCH


def _key() -> bytes:
    return hashlib.sha256(b"lgn-site:" + _password().encode("utf-8")).digest()


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def _unb64(value: str) -> bytes:
    return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))


def verify_password(candidate: str) -> bool:
    """Constant-time comparison; False when no password is configured."""
    expected = _password()
    return bool(expected) and hmac.compare_digest((candidate or "").strip().encode("utf-8"), expected.encode("utf-8"))


def create_cookie() -> str:
    """A signed pass, good until launch (after which nothing asks for it)."""
    payload = json.dumps({"exp": int(PUBLIC_LAUNCH.timestamp())}, separators=(",", ":")).encode("utf-8")
    return f"{_b64(payload)}.{_b64(hmac.new(_key(), payload, hashlib.sha256).digest())}"


def cookie_max_age(now: datetime | None = None) -> int:
    return max(0, int((PUBLIC_LAUNCH - (now or datetime.now(timezone.utc))).total_seconds()))


def verify_cookie(value: str | None) -> bool:
    """True for a well-formed, correctly signed, unexpired pass. Fails closed."""
    if not value or not _password():
        return False
    try:
        encoded_payload, encoded_signature = value.split(".")
        payload, signature = _unb64(encoded_payload), _unb64(encoded_signature)
        if not hmac.compare_digest(signature, hmac.new(_key(), payload, hashlib.sha256).digest()):
            return False
        expiry = json.loads(payload.decode("utf-8")).get("exp")
    except (ValueError, TypeError, AttributeError, UnicodeDecodeError):
        return False
    return isinstance(expiry, int) and datetime.now(timezone.utc).timestamp() < expiry


def needs_pass(path: str, method: str = "GET") -> bool:
    """Whether a request to `path` must carry the pass while the gate is up."""
    if method in ("GET", "HEAD") and OPEN_READS.fullmatch(path):
        return False
    return path.startswith("/api") and not path.startswith(OPEN_PATHS)
