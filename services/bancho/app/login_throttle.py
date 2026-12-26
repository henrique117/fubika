"""Limite de tentativas de senha erradas no login do jogo.

O estado fica em memória, como o das sessões: o bancho roda em um processo só e
um restart apenas zera a contagem.
"""

from __future__ import annotations

import time
from collections import deque
from collections.abc import Callable
from collections.abc import Hashable

from app.utils import make_safe_name

WINDOW_SECONDS = 5 * 60

# Por IP + conta: segura quem insiste em uma conta sem trancar o dono dela,
# que entra por outro IP.
MAX_FAILURES_PER_ACCOUNT = 10

# Por IP: segura quem testa a mesma senha em muitas contas. É mais alto porque
# várias pessoas podem dividir o mesmo IP.
MAX_FAILURES_PER_IP = 50


class LoginThrottle:
    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self._clock = clock
        self._attempts: dict[Hashable, deque[float]] = {}
        self._next_cleanup = 0.0

    def try_acquire(self, ip: str, username: str) -> bool:
        """Registra uma tentativa; devolve False se o limite já foi atingido.

        A tentativa conta antes de a senha ser conferida, para que várias
        requisições simultâneas não passem juntas pelo limite. Se a senha
        estiver certa, `release` desfaz a contagem.
        """
        now = self._clock()
        self._cleanup(now)

        account_key = (ip, make_safe_name(username))
        if (
            self._count(account_key, now) >= MAX_FAILURES_PER_ACCOUNT
            or self._count(ip, now) >= MAX_FAILURES_PER_IP
        ):
            return False

        self._attempts.setdefault(account_key, deque()).append(now)
        self._attempts.setdefault(ip, deque()).append(now)
        return True

    def release(self, ip: str, username: str) -> None:
        """Desfaz a contagem depois de um login com a senha certa."""
        self._attempts.pop((ip, make_safe_name(username)), None)

        ip_attempts = self._attempts.get(ip)
        if ip_attempts:
            ip_attempts.pop()

    def _count(self, key: Hashable, now: float) -> int:
        attempts = self._attempts.get(key)
        if attempts is None:
            return 0
        while attempts and now - attempts[0] >= WINDOW_SECONDS:
            attempts.popleft()
        return len(attempts)

    def _cleanup(self, now: float) -> None:
        """Descarta chaves vencidas, para a memória não crescer sem limite."""
        if now < self._next_cleanup:
            return
        self._next_cleanup = now + WINDOW_SECONDS
        for key in list(self._attempts):
            if self._count(key, now) == 0:
                del self._attempts[key]


login_throttle = LoginThrottle()
