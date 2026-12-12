import asyncio

from app.utils import cache_backend


def test_cache_purge_les_entrees_expirees_et_borne_la_memoire(monkeypatch):
    now = 0.0
    monkeypatch.setattr(cache_backend, "monotonic", lambda: now)

    async def exercise():
        nonlocal now
        cache = cache_backend.BoundedMemoryCache(max_entries=2, max_value_size=10)
        await cache.set("rank:a", b"a", expire=2)
        await cache.set("rank:b", b"b", expire=1)
        now = 1.5
        assert await cache.get_with_ttl("rank:a") == (1, b"a")
        await cache.set("rank:c", b"c", expire=5)
        assert list(cache._entries) == ["rank:a", "rank:c"]

        assert await cache.get("rank:a") == b"a"
        await cache.set("rank:d", b"d", expire=5)
        assert await cache.get("rank:c") is None
        await cache.set("rank:large", b"x" * 11, expire=5)
        assert await cache.get("rank:large") is None
        assert await cache.clear(namespace="rank:") == 2
        assert await cache.clear(key="inconnue") == 0

    asyncio.run(exercise())
