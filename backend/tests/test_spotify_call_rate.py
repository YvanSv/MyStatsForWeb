import asyncio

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
