"""Alerts to LGN: a film held, a guide awaiting review, a viewer's report.

Always logged. Emailed too when FILM_ALERT_EMAILS and RESEND_API_KEY are set
(Resend's HTTP API; nothing else needs installing). A failed send is logged and
never breaks what triggered it: an alert is a convenience, the review queue in the
admin is the record.
"""

from __future__ import annotations

import logging

import httpx

from app.config import settings

log = logging.getLogger("lgn.alerts")

RESEND_URL = "https://api.resend.com/emails"


def recipients() -> list:
    return [e.strip() for e in settings.FILM_ALERT_EMAILS.split(",") if e.strip()]


def alert(subject: str, body: str = "") -> None:
    log.warning("LGN alert: %s", subject)
    to = recipients()
    if not to or not settings.RESEND_API_KEY:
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
            log.error("alert email refused (%s): %s", response.status_code, response.text[:200])
    except Exception:  # noqa: BLE001 -- an alert must never break the job
        log.exception("alert email failed")
