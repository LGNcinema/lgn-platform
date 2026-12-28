"""Email to LGN: alerts (a film held, a guide that failed review, a viewer's report) and notes (an
"Improve this" suggestion, which is read when there is time and isn't an alert).

Always logged. Emailed too when FILM_ALERT_EMAILS and RESEND_API_KEY are set
(Resend's HTTP API; nothing else needs installing). A failed send is logged and
never breaks what triggered it: an email is a convenience, the admin is the record.
"""

from __future__ import annotations

import contextlib
import contextvars
import logging

import httpx

from app.config import settings

log = logging.getLogger("lgn.alerts")

RESEND_URL = "https://api.resend.com/emails"
# A dry run (the admin's, or the command-line tool's) emails nobody: what it finds is on screen already.
_quiet = contextvars.ContextVar("lgn_notify_quiet", default=False)


@contextlib.contextmanager
def quiet():
    """Inside this block, alerts and notes are logged but not emailed. Only the code inside is affected,
    not the server's other requests."""
    token = _quiet.set(True)
    try:
        yield
    finally:
        _quiet.reset(token)


def recipients() -> list:
    return [e.strip() for e in settings.FILM_ALERT_EMAILS.split(",") if e.strip()]


def _send(subject: str, body: str) -> None:
    to = recipients()
    if not to or not settings.RESEND_API_KEY or _quiet.get():
        return
    try:
        response = httpx.post(
            RESEND_URL,
            headers={"Authorization": f"Bearer {settings.RESEND_API_KEY}"},
            json={
                "from": settings.FILM_ALERT_FROM or "LGN Library <onboarding@resend.dev>",
                "to": to,
                "subject": subject,
                "text": body or subject,
            },
            timeout=10,
        )
        if response.status_code >= 400:
            log.error("email refused (%s): %s", response.status_code, response.text[:200])
    except Exception:  # noqa: BLE001 -- an email must never break the job
        log.exception("email failed")


def alert(subject: str, body: str = "") -> None:
    """Something LGN should look at soon."""
    log.warning("LGN alert: %s", subject)
    _send(subject, body)


def note(subject: str, body: str = "") -> None:
    """Something LGN will want to read, but nothing to act on at once: not an alert."""
    log.info("LGN note: %s", subject)
    _send(subject, body)
