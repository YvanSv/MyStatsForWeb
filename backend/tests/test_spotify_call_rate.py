import asyncio
from threading import Event

import pytest

from app.data_import.workers.spotify.utils import api_call


def test_espacement_des_appels_inclut_les_echecs(monkeypatch):
    clock = 0.0
    starts = []

    async def sleep(seconds):
        nonlocal clock
        clock += seconds

    def spotify_call(fails=False):
        starts.append(clock)
        if fails:
            raise RuntimeError("Réponse Spotify indisponible")

    monkeypatch.setattr(api_call, "_last_started_at", None)
    monkeypatch.setattr(api_call, "monotonic", lambda: clock)
    monkeypatch.setattr(api_call.asyncio, "sleep", sleep)

    async def run_calls():
        await api_call.run_spotify_task(spotify_call)
        with pytest.raises(RuntimeError):
            await api_call.run_spotify_task(spotify_call, fails=True)
        await api_call.run_spotify_task(spotify_call)

    asyncio.run(run_calls())
    assert starts == [0, 2.25, 4.5]


def test_annulation_ne_libere_pas_un_appel_spotify_encore_en_cours(monkeypatch):
    monkeypatch.setattr(api_call, "_execution_lock", asyncio.Lock())
    monkeypatch.setattr(api_call, "_last_started_at", None)
    monkeypatch.setattr(api_call, "MIN_CALL_INTERVAL", 0)

    async def run_calls():
        loop = asyncio.get_running_loop()
        first_started = asyncio.Event()
        second_started = asyncio.Event()
        release = Event()

        def first_call():
            loop.call_soon_threadsafe(first_started.set)
            assert release.wait(5)

        async def second_call():
            second_started.set()

        first = asyncio.create_task(api_call.run_spotify_task(first_call))
        second = None
        try:
            await asyncio.wait_for(first_started.wait(), timeout=5)
            first.cancel()
            with pytest.raises(asyncio.CancelledError):
                await first
            second = asyncio.create_task(api_call.run_spotify_task(second_call))
            await asyncio.sleep(0)
            assert not second_started.is_set()
        finally:
            release.set()
            if second is not None:
                await asyncio.wait_for(second, timeout=5)
        assert second_started.is_set()

    asyncio.run(run_calls())
