"""Feature flags the admin portal can flip at runtime (Feature flags, in the admin's sidebar).

Each flag is one entry in FLAGS: what it is called and does (shown in the admin), and its default, from the
server's settings. A saved admin switch wins over the default; clearing it goes back to the default. The saved
value lives in `site_settings`, so preview and production -- which have separate databases -- can differ with
no redeploy. A flag marked `public` is sent to the site (/api/features); the others only matter to the server.

To add a flag: add an entry here, then read it with `enabled(db, KEY)` where it applies.
"""

from dataclasses import dataclass
from typing import Callable, Optional

from sqlalchemy.orm import Session

from app import models
from app.config import settings

BEYOND = "beyond_the_screen"
AI_GUIDES = "ai_guides"


@dataclass(frozen=True)
class Flag:
    key: str
    label: str
    description: str
    # The server's default, from its settings: what applies until the admin sets the flag.
    default: Callable[[], bool]
    # Sent to the site in /api/features.
    public: bool = False

    @property
    def setting(self) -> str:
        """Its row in site_settings."""
        return f"{self.key}_enabled"


def _ai_default() -> bool:
    """FILM_AI_ENABLED when set; unset, on in development (sample guides, no model needed) and off elsewhere."""
    if settings.FILM_AI_ENABLED is not None:
        return settings.FILM_AI_ENABLED
    return settings.ENV == "development"


FLAGS = {
    flag.key: flag
    for flag in (
        Flag(
            key=BEYOND,
            label="Go Beyond films",
            description=(
                "Any film beyond LGN's own, for visitors: the film search, every film's page and the Credits tab. "
                "Off, the site is as it was before: the search says it's on its way, film pages don't exist, and "
                "no AI-started guide is written. The admin keeps working either way."
            ),
            default=lambda: bool(settings.BEYOND_THE_SCREEN_ENABLED),
            public=True,
        ),
        Flag(
            key=AI_GUIDES,
            label="AI-started guides",
            description=(
                "Guides the AI writes for Go Beyond films. Off, none is written, and a section still at "
                "AI-started shows the Universal guide (nothing is deleted). LGN and Filmmaker guides still show. "
                "LGN's own stories are not affected."
            ),
            default=_ai_default,
        ),
    )
}


def _row(db: Session, flag: Flag) -> Optional[models.SiteSetting]:
    return db.query(models.SiteSetting).filter(models.SiteSetting.key == flag.setting).first()


def enabled(db: Session, key: str) -> bool:
    flag = FLAGS[key]
    row = _row(db, flag)
    return row.value == "true" if row else flag.default()


def source(db: Session, key: str) -> str:
    """"admin": the switch was set in the admin. "default": the server's settings apply."""
    return "admin" if _row(db, FLAGS[key]) else "default"


def set_flag(db: Session, key: str, value: Optional[bool]) -> None:
    """True/False saves the admin's choice; None clears it (back to the default)."""
    flag = FLAGS[key]
    row = _row(db, flag)
    if value is None:
        if row:
            db.delete(row)
    elif row:
        row.value = "true" if value else "false"
    else:
        db.add(models.SiteSetting(key=flag.setting, value="true" if value else "false"))
    db.commit()


def public_flags(db: Session) -> dict:
    return {key: enabled(db, key) for key, flag in FLAGS.items() if flag.public}
