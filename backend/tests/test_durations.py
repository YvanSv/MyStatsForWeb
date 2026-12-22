import io
import json
from datetime import datetime

from sqlmodel import select

from app.data_import.workers.spotify.SpotifyWorker import spotify_worker
from app.models import MusicProvider, Track, TrackHistory, TrackMapping
from app.utils.durations import OVERSHOOT_TOLERANCE_MS, cap_small_overshoots


def add_play(db, user_id, track_id, ms, day=1):
    db.add(TrackHistory(played_at=datetime(2024, 1, day), ms_played=ms, provider=MusicProvider.SPOTIFY,
                        user_id=user_id, track_id=track_id))


def test_cap_small_overshoots_respecte_la_tolerance_et_la_liste_de_titres(db, make_user):
    user = make_user()
    a = Track(title="a", duration_ms=180000)
    b = Track(title="b", duration_ms=200000)
    unknown = Track(title="inconnue", duration_ms=0)
    missing = Track(title="sans durée")
    db.add_all([a, b, unknown, missing]); db.commit()
    for day, ms in enumerate((180001, 180000 + OVERSHOOT_TOLERANCE_MS, 180000 + OVERSHOOT_TOLERANCE_MS + 1, 1000), start=1):
        add_play(db, user.id, a.id, ms, day)
    add_play(db, user.id, b.id, 200500)
    add_play(db, user.id, unknown.id, 60000)
    add_play(db, user.id, missing.id, 60000)
    db.commit()

    assert cap_small_overshoots(db, [a.id]) == 2
    db.commit()
    plays = lambda track: sorted(h.ms_played for h in db.exec(select(TrackHistory).where(TrackHistory.track_id == track.id)))
    assert plays(a) == [1000, 180000, 180000, 182001]
    assert plays(b) == [200500]
    assert cap_small_overshoots(db, []) == 0
    assert cap_small_overshoots(db) == 1
    db.commit()
    assert plays(b) == [200000]
    assert plays(unknown) == [60000] and plays(missing) == [60000]


def test_import_spotify_corrige_les_arrondis_des_titres_de_duree_connue(client, make_user, db, monkeypatch):
    async def noop():
        return None

    monkeypatch.setattr(spotify_worker, "repair_metadata", noop)
    track = Track(title="Connu", duration_ms=180000)
    db.add(track); db.commit()
    db.add(TrackMapping(provider=MusicProvider.SPOTIFY, provider_id="known", track_id=track.id)); db.commit()
    make_user(session_id="sid-d")
    client.cookies.set("session_id", "sid-d")
    entries = [{"spotify_track_uri": "spotify:track:known", "ts": f"2026-01-0{day}T10:00:00Z", "ms_played": ms,
                "master_metadata_track_name": "Connu"} for day, ms in ((1, 180007), (2, 240000))]
    response = client.post("/import/spotify",
                           files=[("files", ("a.json", io.BytesIO(json.dumps(entries).encode()), "application/json"))])
    assert response.status_code == 200, response.text
    db.expire_all()
    assert sorted(h.ms_played for h in db.exec(select(TrackHistory).where(TrackHistory.track_id == track.id))) == [180000, 240000]
