"""The limit on admin password guesses: a few wrong ones from an address, then a wait.

Counted in the database, unlike app/ratelimit.py, so the limit holds however
many server instances Vercel runs. Per address, not for everyone at once: a
stranger guessing can't lock LGN out. Addresses are kept only as keyed hashes,
and only for as long as they count.
"""

import hashlib
import hmac
import math
from datetime import datetime, timedelta

from fastapi import HTTPException, Request, status
from sqlalchemy.orm import Session

from app import auth, models, ratelimit

MAX_TRIES = 5
WINDOW = timedelta(minutes=15)


def _address(request: Request) -> str:
    return hmac.new(auth._signing_secret(), ratelimit.client_ip(request).encode("utf-8"), hashlib.sha256).hexdigest()


def start(db: Session, request: Request) -> None:
    """Count this try, before the password is looked at (so tries sent together
    can't slip past), or raise 429 when the address has used its tries. A
    refused try isn't counted: the wait doesn't grow by trying again."""
    Try, now, address = models.AdminLoginAttempt, datetime.utcnow(), _address(request)
    db.query(Try).filter(Try.created_at <= now - WINDOW).delete(synchronize_session=False)
    mine = Try(address=address, created_at=now)
    db.add(mine)
    db.commit()
    times = [t for (t,) in db.query(Try.created_at).filter(Try.address == address).order_by(Try.created_at)]
    if len(times) <= MAX_TRIES:
        return
    db.delete(mine)
    db.commit()
    seconds = max(1, math.ceil((times[0] + WINDOW - now).total_seconds()))
    minutes = math.ceil(seconds / 60)
    raise HTTPException(
        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        detail=f"Too many wrong passwords. Try again in {minutes} minute{'' if minutes == 1 else 's'}.",
        headers={"Retry-After": str(seconds)},
    )


def clear(db: Session, request: Request) -> None:
    """The right password: this address starts afresh."""
    Try = models.AdminLoginAttempt
    db.query(Try).filter(Try.address == _address(request)).delete(synchronize_session=False)
    db.commit()
