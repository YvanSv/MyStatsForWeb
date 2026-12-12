from collections import OrderedDict
from math import ceil
from time import monotonic

from fastapi_cache.types import Backend


class BoundedMemoryCache(Backend):
    """Cache local borné, avec expiration et éviction des clés les moins utilisées."""

    def __init__(self, max_entries: int = 256, max_value_size: int = 65_536):
        self._max_entries = max_entries
        self._max_value_size = max_value_size
        self._entries: OrderedDict[str, tuple[float, bytes]] = OrderedDict()

    async def get_with_ttl(self, key: str) -> tuple[int, bytes | None]:
        entry = self._entries.get(key)
        if entry is None:
            return 0, None
        expires_at, value = entry
        ttl = ceil(expires_at - monotonic())
        if ttl <= 0:
            del self._entries[key]
            return 0, None
        self._entries.move_to_end(key)
        return ttl, value

    async def get(self, key: str) -> bytes | None:
        _, value = await self.get_with_ttl(key)
        return value

    async def set(self, key: str, value: bytes, expire: int | None = None) -> None:
        if expire is None or expire <= 0 or len(value) > self._max_value_size:
            self._entries.pop(key, None)
            return
        now = monotonic()
        expired = [name for name, (deadline, _) in self._entries.items() if deadline <= now]
        for name in expired:
            del self._entries[name]
        self._entries[key] = (now + expire, value)
        self._entries.move_to_end(key)
        if len(self._entries) > self._max_entries:
            self._entries.popitem(last=False)

    async def clear(self, namespace: str | None = None, key: str | None = None) -> int:
        if namespace:
            keys = [name for name in self._entries if name.startswith(namespace)]
        elif key in self._entries:
            keys = [key]
        else:
            return 0
        for name in keys:
            del self._entries[name]
        return len(keys)
