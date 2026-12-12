import json
from datetime import datetime
from uuid import uuid4

from sqlmodel import select

from app.data.my import refresh
from app.data_import.apple_music import apple_music_worker
from app.data_import.spotify import spotify_worker
from app.models import MusicProvider, TrackHistory, UserAccount


def test_undo_ne_supprime_que_les_ecoutes_du_lot(client, db, make_user, monkeypatch):
    async def no_worker():
        pass

    monkeypatch.setattr(spotify_worker, "repair_metadata", no_worker)
    owner = make_user(session_id="batch-owner")
    make_user(session_id="batch-visitor")
    client.cookies.set("session_id", "batch-owner")
    play = {"spotify_track_uri": "spotify:track:abc", "ts": "2026-06-10T10:00:00Z", "ms_played": 60000}
    for rows in ([play], [play, {**play, "ts": "2026-06-11T10:00:00Z"}]):
        response = client.post("/import/spotify", files=[("files", ("example.json", json.dumps(rows), "application/json"))])
        assert response.status_code == 200, response.text
    batches = client.get("/import/batches").json()["batches"]
    assert [(row["added"], row["duplicates"]) for row in batches] == [(1, 1), (1, 0)]
    path = f"/import/batches/{batches[0]['id']}"
    client.cookies.set("session_id", "batch-visitor")
    assert client.get("/import/batches").json()["batches"] == []
    assert client.delete(path).status_code == 404
    client.cookies.set("session_id", "batch-owner")
    assert client.delete(path).json() == {"removed": 1}
    assert client.delete(path).json() == {"removed": 0}
    remaining = db.exec(select(TrackHistory).where(TrackHistory.user_id == owner.id)).all()
    assert len(remaining) == 1 and remaining[0].import_batch_id == batches[1]["id"]


def test_apple_regroupe_les_morceaux_du_meme_envoi(client, make_user, monkeypatch):
    async def no_worker():
        pass

    monkeypatch.setattr(apple_music_worker, "repair_metadata", no_worker)
    make_user(session_id="apple-batches")
    client.cookies.set("session_id", "apple-batches")
    key = uuid4()
    path = f"/import/apple?batch_key={key}"
    play = {"apple_track_id": "apple-id", "song_name": "Titre", "artist_name": "Artiste", "ms_played": 60000}
    for day in (10, 11):
        response = client.post(path, json=[{**play, "played_at": f"2026-06-{day}T10:00:00Z"}])
        assert response.status_code == 200, response.text
    assert client.post(f"{path}&skipped_rows=2", json=[]).status_code == 200
    batches = client.get("/import/batches").json()["batches"]
    assert len(batches) == 1 and batches[0]["added"] == batches[0]["skipped"] == 2
    assert client.delete(f"/import/batches/{batches[0]['id']}").json() == {"removed": 2}
    assert client.post(path, json=[{**play, "played_at": "2026-06-10T10:00:00Z"}]).status_code == 409


def test_imports_normalisent_le_meme_instant_avant_deduplication(client, db, make_user, monkeypatch):
    async def no_worker():
        pass

    monkeypatch.setattr(spotify_worker, "repair_metadata", no_worker)
    monkeypatch.setattr(apple_music_worker, "repair_metadata", no_worker)
    owner = make_user(session_id="timezone-imports")
    client.cookies.set("session_id", "timezone-imports")
    timestamps = ["2026-06-15T00:30:00+02:00", "2026-06-14T22:30:00Z", "2026-06-14T22:30:00"]

    for index, timestamp in enumerate(timestamps):
        spotify = [{"spotify_track_uri": "spotify:track:abc", "ts": timestamp, "ms_played": 60000}]
        apple = [{"apple_track_id": "apple-id", "song_name": "Titre", "artist_name": "Artiste",
                  "ms_played": 60000, "played_at": timestamp}]
        responses = [
            client.post("/import/spotify", files=[("files", ("export.json", json.dumps(spotify), "application/json"))]),
            client.post("/import/apple", json=apple),
        ]
        for response in responses:
            assert response.status_code == 200, response.text
            assert response.json()["added"] == int(index == 0)
            assert response.json()["duplicates"] == int(index != 0)

    rows = db.exec(select(TrackHistory).where(TrackHistory.user_id == owner.id)).all()
    assert [row.played_at for row in rows] == [datetime(2026, 6, 14, 22, 30)] * 2


def test_sync_spotify_reconnait_une_ecoute_importee(client, db, make_user, monkeypatch):
    async def no_worker():
        pass

    async def access_token(*_):
        return "test"

    class Spotify:
        def current_user_recently_played(self, *, limit, before):
            return {"items": [
                {"track": {"id": "abc", "duration_ms": 60000}, "played_at": "2026-06-15T00:30:00+02:00"}
            ]}

    monkeypatch.setattr(spotify_worker, "repair_metadata", no_worker)
    monkeypatch.setattr(refresh, "get_valid_access_token", access_token)
    monkeypatch.setattr(refresh, "get_spotify_users_client", lambda _: Spotify())
    owner = make_user(session_id="timezone-refresh")
    db.add(UserAccount(provider=MusicProvider.SPOTIFY, provider_user_id="spotify-user", user_id=owner.id))
    db.commit()
    client.cookies.set("session_id", "timezone-refresh")
    rows = [{"spotify_track_uri": "spotify:track:abc", "ts": "2026-06-14T22:30:00Z", "ms_played": 60000}]
    uploaded = client.post("/import/spotify", files=[("files", ("export.json", json.dumps(rows), "application/json"))])
    assert uploaded.status_code == 200, uploaded.text

    response = client.get("/data/my/refresh")
    assert response.status_code == 200, response.text
    play = db.exec(select(TrackHistory).where(TrackHistory.user_id == owner.id)).one()
    assert play.import_batch_id is not None
