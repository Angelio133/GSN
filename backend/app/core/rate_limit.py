"""Limite de tentatives de connexion par adresse IP (fenêtre glissante, en mémoire).

Suffisant pour une instance unique. Le verrouillage par compte, lui, est en base
(users.failed_logins / locked_until) et survit aux redémarrages.
"""
import threading
import time
from collections import defaultdict, deque

from app.core.config import get_settings


class SlidingWindowLimiter:
    def __init__(self) -> None:
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def allow(self, key: str, max_hits: int, window_seconds: int) -> bool:
        now = time.monotonic()
        with self._lock:
            hits = self._hits[key]
            while hits and now - hits[0] > window_seconds:
                hits.popleft()
            if len(hits) >= max_hits:
                return False
            hits.append(now)
            return True


login_limiter = SlidingWindowLimiter()


def login_allowed_for_ip(ip: str | None) -> bool:
    s = get_settings()
    return login_limiter.allow(f"login:{ip or 'unknown'}", s.login_ip_max_per_window, s.login_ip_window_minutes * 60)
