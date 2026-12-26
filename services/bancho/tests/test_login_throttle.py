from __future__ import annotations

from app.login_throttle import MAX_FAILURES_PER_ACCOUNT
from app.login_throttle import MAX_FAILURES_PER_IP
from app.login_throttle import WINDOW_SECONDS
from app.login_throttle import LoginThrottle


class FakeClock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


def exhaust_account(throttle: LoginThrottle, ip: str, name: str) -> None:
    for _ in range(MAX_FAILURES_PER_ACCOUNT):
        assert throttle.try_acquire(ip, name)


def test_blocks_account_after_limit() -> None:
    throttle = LoginThrottle(FakeClock())
    exhaust_account(throttle, "1.1.1.1", "Dono Teste")

    assert not throttle.try_acquire("1.1.1.1", "Dono Teste")
    # a mesma conta, escrita de outro jeito
    assert not throttle.try_acquire("1.1.1.1", "dono_teste")


def test_does_not_lock_out_the_owner_on_another_ip() -> None:
    throttle = LoginThrottle(FakeClock())
    exhaust_account(throttle, "1.1.1.1", "dono")

    assert throttle.try_acquire("2.2.2.2", "dono")


def test_blocks_ip_trying_many_accounts() -> None:
    throttle = LoginThrottle(FakeClock())
    for i in range(MAX_FAILURES_PER_IP):
        assert throttle.try_acquire("1.1.1.1", f"conta{i}")

    assert not throttle.try_acquire("1.1.1.1", "mais-uma")


def test_successful_logins_never_count() -> None:
    throttle = LoginThrottle(FakeClock())
    for _ in range(MAX_FAILURES_PER_IP * 2):
        assert throttle.try_acquire("1.1.1.1", "dono")
        throttle.release("1.1.1.1", "dono")


def test_limit_expires_and_memory_is_released() -> None:
    clock = FakeClock()
    throttle = LoginThrottle(clock)
    exhaust_account(throttle, "1.1.1.1", "dono")

    clock.now += WINDOW_SECONDS
    assert throttle.try_acquire("2.2.2.2", "outra")
    assert "1.1.1.1" not in throttle._attempts
    assert throttle.try_acquire("1.1.1.1", "dono")
