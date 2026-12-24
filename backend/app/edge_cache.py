"""Vercel's copy of the public content, and clearing it when an admin saves.

Public read-only content (stories, the About and legal pages, the shared texts,
the Witness quotes, the storyboard) is cached at Vercel's edge: fresh for a
minute, then served stale for up to a week while the edge refreshes it in the
background, so a visitor after a quiet spell needn't wait for this function and
Neon to wake. Those responses carry one tag, and any admin change deletes it,
so the next visitor gets the new content (Justin, 2026-12). A scheduled release
has no save to go with it, so the stories' copies run out at that moment
instead (`until`). Photos aren't tagged: a replaced photo has a new address.

"Delete", not Vercel's "invalidate", which would show the old copy once more.
It goes through the REST API because Vercel's Python runtime doesn't connect
its SDK's purge calls (vercel-cache's dangerously_delete_by_tag silently does
nothing): vercel.com/docs/caching/cdn-cache/purge.

Without VERCEL_PURGE_TOKEN, or if Vercel refuses, the save still stands and
the site catches up by itself: a minute, then one visit.
"""
import json
import logging
import os
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime

from app.config import settings

logger = logging.getLogger(__name__)

FRESH_SECONDS, STALE_SECONDS = 60, 604800
PUBLIC_CONTENT_CACHE = f"public, s-maxage={FRESH_SECONDS}, stale-while-revalidate={STALE_SECONDS}"
CONTENT_TAG = "content"

PURGE_URL = "https://api.vercel.com/v1/edge-cache/dangerously-delete-by-tags"
TIMEOUT_SECONDS = 4
WRITE_METHODS = {"POST", "PUT", "PATCH", "DELETE"}


def until(release: datetime | None, now: datetime) -> str:
    """PUBLIC_CONTENT_CACHE for what depends on which stories are published:
    with a release scheduled, the copy runs out, stale use included, at that
    moment, so the first visitor after it gets the new story."""
    if release is None:
        return PUBLIC_CONTENT_CACHE
    left = int((release - now).total_seconds())
    if left < 1:
        return "no-store"
    fresh = min(FRESH_SECONDS, left)
    return f"public, s-maxage={fresh}, stale-while-revalidate={min(STALE_SECONDS, left - fresh)}"


def is_content(cache_control: str | None) -> bool:
    """Whether a response is public content the edge keeps (photos, which set
    a browser max-age first, aren't)."""
    return (cache_control or "").startswith("public, s-maxage=")


def changes_content(method: str, path: str) -> bool:
    """Whether a request that succeeded may have changed public content: any
    admin write but logging in."""
    return (
        method in WRITE_METHODS
        and path.startswith(("/api/admin/", "/api/capsules"))
        and path != "/api/admin/login"
    )


def clear() -> bool:
    """Delete the edge's copies in this environment (production or preview).
    True when Vercel accepted it."""
    project = os.getenv("VERCEL_PROJECT_ID")
    if not project:
        return False  # not on Vercel: nothing cached
    if not settings.VERCEL_PURGE_TOKEN:
        logger.warning("VERCEL_PURGE_TOKEN is not set; the edge keeps its copy until it expires.")
        return False
    query = urllib.parse.urlencode({"projectIdOrName": project, "slug": settings.VERCEL_TEAM_SLUG})
    target = "production" if os.getenv("VERCEL_ENV") == "production" else "preview"
    request = urllib.request.Request(
        f"{PURGE_URL}?{query}",
        data=json.dumps({"tags": [CONTENT_TAG], "target": target}).encode(),
        method="POST",
        headers={
            "Authorization": f"Bearer {settings.VERCEL_PURGE_TOKEN}",
            "Content-Type": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as response:
            return 200 <= response.status < 300
    except urllib.error.HTTPError as err:
        logger.error("Clearing Vercel's cache failed: HTTP %s %s", err.code, err.read(500).decode(errors="replace"))
    except (urllib.error.URLError, TimeoutError, OSError) as err:
        logger.error("Clearing Vercel's cache failed: %s", err)
    return False
