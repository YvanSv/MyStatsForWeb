import asyncio
from importlib import import_module
from types import SimpleNamespace

from sqlmodel import Session, select

from app.models import AppleTrackEnrichment, CreateRequest, MusicProvider, Track, TrackMapping


worker_module = import_module("app.data_import.workers.AppleMusicWorker")


def test_echec_spotify_ne_classe_pas_une_piste_comme_introuvable(engine, monkeypatch):
    async def merge_noop():
        pass

    responses = iter([RuntimeError("Spotify indisponible"), {"tracks": {"items": []}}])
    calls = []

    async def spotify_call(*_, **__):
        calls.append(True)
        response = next(responses)
        if isinstance(response, RuntimeError):
            raise response
        return response

    monkeypatch.setattr(worker_module, "get_session", lambda: iter((Session(engine),)))
    monkeypatch.setattr(worker_module, "get_spotify_client", lambda: SimpleNamespace(search=lambda: None))
    monkeypatch.setattr(worker_module, "run_spotify_task", spotify_call)
    monkeypatch.setattr(worker_module.merge_worker, "merge_repair", merge_noop)

    with Session(engine) as db:
        db.connection().exec_driver_sql("PRAGMA foreign_keys = ON")
        track = Track(title="Titre Apple")
        db.add(track)
        db.flush()
        track_id = track.id
        db.add(TrackMapping(provider=MusicProvider.APPLE_MUSIC, provider_id="apple-track", track_id=track_id))
        db.commit()

    worker = worker_module.apple_music_worker
    asyncio.run(worker._process_queue())
    with Session(engine) as db:
        assert db.get(AppleTrackEnrichment, track_id) is None
    assert not worker.is_running

    asyncio.run(worker._process_queue())
    asyncio.run(worker._process_queue())
    with Session(engine) as db:
        assert db.get(Track, track_id).artist_id is None
        assert db.get(AppleTrackEnrichment, track_id).status == "unmatched"
        assert not db.exec(select(CreateRequest)).all()
    assert len(calls) == 2
