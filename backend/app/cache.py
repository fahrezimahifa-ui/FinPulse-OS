"""Thread-safe DuckDB-versioned LRU cache for immutable quantitative analytics."""

from __future__ import annotations

import hashlib
import json
import threading
from collections import OrderedDict
from pathlib import Path
from typing import Any, Callable, TypeVar

T = TypeVar("T")

MAX_CACHE_ENTRIES = 256


class AnalyticsCache:
    """In-memory LRU cache automatically versioned by explicit mutation epoch and DB mtime/size."""

    def __init__(self, maxsize: int = MAX_CACHE_ENTRIES) -> None:
        self._maxsize = maxsize
        self._store: OrderedDict[str, Any] = OrderedDict()
        self._lock = threading.Lock()
        self._epoch = 0

    def invalidate(self) -> None:
        with self._lock:
            self._epoch += 1
            self._store.clear()

    def _db_signature(self, db_path: Path) -> str:
        try:
            st = db_path.stat()
            return f"{db_path.resolve()}:{st.st_size}:{st.st_mtime_ns}:{self._epoch}"
        except OSError:
            return f"{db_path}:missing:{self._epoch}"

    def make_key(self, db_path: Path, namespace: str, payload: dict[str, Any]) -> str:
        raw = json.dumps(payload, sort_keys=True, default=str, separators=(",", ":"))
        digest = hashlib.sha256(raw.encode("utf-8")).hexdigest()[:24]
        return f"{self._db_signature(db_path)}|{namespace}|{digest}"

    def get_or_compute(
        self,
        db_path: Path,
        namespace: str,
        payload: dict[str, Any],
        compute: Callable[[], T],
    ) -> T:
        key = self.make_key(db_path, namespace, payload)
        with self._lock:
            if key in self._store:
                self._store.move_to_end(key)
                return self._store[key]

        value = compute()

        with self._lock:
            self._store[key] = value
            self._store.move_to_end(key)
            while len(self._store) > self._maxsize:
                self._store.popitem(last=False)
        return value


analytics_cache = AnalyticsCache()
