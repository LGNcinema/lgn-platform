"""The limit on admin password guesses (app/login_limit.py)."""
from datetime import timedelta

import pytest

from app import login_limit, models


@pytest.fixture(autouse=True)
def no_tries(db):
    yield
    db.query(models.AdminLoginAttempt).delete()
    db.commit()


def attempt(client, password, address="203.0.113.7"):
    return client.post("/api/admin/login", json={"password": password}, headers={"x-forwarded-for": address})


def test_five_wrong_passwords_then_a_wait(client, db):
    assert [attempt(client, "nope").status_code for _ in range(5)] == [401] * 5
    refused = attempt(client, "pw")  # even the right one waits
    assert refused.status_code == 429 and "15 minutes" in refused.json()["detail"]
    assert 0 < int(refused.headers["retry-after"]) <= 900
    attempt(client, "nope")  # trying again doesn't add to the wait
    assert db.query(models.AdminLoginAttempt).count() == 5
    assert attempt(client, "pw", address="198.51.100.2").status_code == 200  # another address isn't held up
    # Over once the tries are 15 minutes old.
    for row in db.query(models.AdminLoginAttempt):
        row.created_at -= login_limit.WINDOW + timedelta(seconds=1)
    db.commit()
    assert attempt(client, "pw").status_code == 200


def test_the_right_password_starts_afresh_and_no_address_is_kept(client, db):
    for _ in range(4):
        attempt(client, "nope")
    assert all("203.0.113.7" not in row.address for row in db.query(models.AdminLoginAttempt))
    assert attempt(client, "pw").status_code == 200
    assert db.query(models.AdminLoginAttempt).count() == 0
    assert [attempt(client, "nope").status_code for _ in range(5)] == [401] * 5
