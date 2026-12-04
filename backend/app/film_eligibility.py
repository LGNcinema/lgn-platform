"""Which films are included ("Which films are included", LGN Library doc).

Films rated G through R, and unrated films (most shorts, festival films and
documentaries). A film is excluded if TMDB marks it adult, or if its MAIN US rating
is NC-17 or X, even when an R-rated cut also exists. Excluded films never appear in
search, and their page isn't found. (The research step adds a second check, beyond_r,
for explicit films released unrated; that one lives in the pipeline.)

LGN can restore an excluded film: that stores a rating override, and from then on
nothing here excludes it.

This is pure logic over TMDB's data, so it is easy to test. Nothing is stored.
"""

from __future__ import annotations

import time
from concurrent.futures import ThreadPoolExecutor
from typing import Callable, Optional

EXCLUDED_RATINGS = {"NC-17", "X"}

# Which of a film's US release entries is its "main" one: the theatrical release.
# TMDB's types: 1 premiere, 2 limited theatrical, 3 theatrical, 4 digital, 5 physical, 6 TV.
_TYPE_ORDER = {3: 0, 2: 1, 1: 2, 4: 3, 5: 4, 6: 5}


def main_us_rating(release_dates: Optional[dict]) -> Optional[str]:
    """A film's main US certification from TMDB's release_dates, or None if unrated.

    The theatrical release counts, earliest first; later cuts (an R-rated edit, an
    unrated director's cut) never replace it. Only if there is no theatrical rating
    does the earliest premiere, digital, physical or TV one count."""
    if not release_dates:
        return None
    us = next((c for c in release_dates.get("results", []) if c.get("iso_3166_1") == "US"), None)
    entries = (us or {}).get("release_dates", []) or []
    ranked = sorted(entries, key=lambda e: (_TYPE_ORDER.get(e.get("type"), 9), e.get("release_date") or ""))
    for entry in ranked:
        rating = (entry.get("certification") or "").strip().upper()
        if rating:
            return rating
    return None


def is_excluded(film: dict, rating_override: Optional[str] = None) -> bool:
    """TMDB-adult or rated NC-17/X, unless LGN restored it."""
    if rating_override:
        return False
    if film.get("adult"):
        return True
    return (film.get("us_rating") or "").upper() in EXCLUDED_RATINGS


# ------------------------------------------------------------------- in search

RATING_TTL_SECONDS = 24 * 3600
_cache: dict = {}  # tmdb_id -> (looked up at, rating)


def _rating(tmdb_id: int, fetch: Callable[[int], Optional[str]]) -> tuple:
    """(rating, ok). A short in-memory cache, so a film is looked up once a day at most."""
    hit = _cache.get(tmdb_id)
    if hit and time.time() - hit[0] < RATING_TTL_SECONDS:
        return hit[1], True
    try:
        rating = fetch(tmdb_id)
    except Exception:  # noqa: BLE001 -- TMDB hiccup: fail open here, the film's page checks again
        return None, False
    _cache[tmdb_id] = (time.time(), rating)
    if len(_cache) > 5000:
        _cache.pop(next(iter(_cache)))
    return rating, True


def filter_results(results: list, decisions: dict, fetch_rating: Callable[[int], Optional[str]]) -> tuple:
    """Search results without the excluded films, and whether every film could be
    checked. `decisions` maps tmdb_id -> "hidden" (LGN removed it, or the research
    excluded it) or "restored" (LGN restored it); a film not in it is checked against
    its US rating. A film whose rating can't be fetched stays (its page checks again),
    and the caller should not let the CDN keep that answer."""
    unknown = [r["tmdb_id"] for r in results if decisions.get(r["tmdb_id"]) is None and r.get("tmdb_id")]
    ratings: dict = {}
    complete = True
    if unknown:
        with ThreadPoolExecutor(max_workers=8) as pool:
            for tmdb_id, (rating, ok) in zip(unknown, pool.map(lambda i: _rating(i, fetch_rating), unknown)):
                ratings[tmdb_id] = rating
                complete = complete and ok
    kept = []
    for r in results:
        decision = decisions.get(r.get("tmdb_id"))
        if decision == "hidden":
            continue
        if decision != "restored" and (ratings.get(r.get("tmdb_id")) or "").upper() in EXCLUDED_RATINGS:
            continue
        kept.append(r)
    return kept, complete
