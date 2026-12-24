"""Givebutter, for the monthly email.

The footer's "Newsletter" form and the Storyboard form's "Email me when each
month's film arrives" box add the person to LGN's Givebutter contacts,
subscribed to email and tagged with where they signed up. Givebutter matches an existing contact by email and adds the tag to it rather than
making a duplicate.

API: POST https://api.givebutter.com/v1/contacts with a Bearer key
(docs.givebutter.com, "Create a contact"). Without GIVEBUTTER_API_KEY this
does nothing. A failure is logged and returned as False: the newsletter form
says so, and a story is kept either way.
"""
import json
import logging
import urllib.error
import urllib.request

from app.config import settings

logger = logging.getLogger(__name__)

CONTACTS_URL = "https://api.givebutter.com/v1/contacts"
NEWSLETTER_TAG = "Newsletter (footer)"
STORYBOARD_TAG = "Monthly email (Storyboard)"
TIMEOUT_SECONDS = 5


def subscribe(email: str, first_name: str, last_name: str, tag: str) -> bool:
    """Add `email` to Givebutter's contacts, subscribed to email. True when
    Givebutter accepted it. Both names are sent (the forms require them)."""
    if not settings.GIVEBUTTER_API_KEY:
        logger.warning("GIVEBUTTER_API_KEY is not set; monthly-email signup skipped.")
        return False
    body = {
        "first_name": first_name,
        "last_name": last_name,
        "primary_email": email,
        "email_subscription": True,
        "tags": [tag],
    }
    request = urllib.request.Request(
        CONTACTS_URL,
        data=json.dumps(body).encode(),
        method="POST",
        headers={
            "Authorization": f"Bearer {settings.GIVEBUTTER_API_KEY}",
            "Content-Type": "application/json",
            "Accept": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as response:
            return 200 <= response.status < 300
    except urllib.error.HTTPError as err:
        detail = err.read(500).decode(errors="replace")
        logger.error("Givebutter monthly-email signup failed: HTTP %s %s", err.code, detail)
    except (urllib.error.URLError, TimeoutError, OSError) as err:
        logger.error("Givebutter monthly-email signup failed: %s", err)
    return False
