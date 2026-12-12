import json
from uuid import uuid4

from sqlmodel import select

from app.data_import.apple_music import apple_music_worker
from app.data_import.spotify import spotify_worker
from app.models import TrackHistory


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
