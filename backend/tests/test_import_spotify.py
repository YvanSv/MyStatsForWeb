import io
import json
from datetime import datetime

from sqlmodel import select

from app.data_import.spotify import parse_spotify_entry, parse_spotify_file
from app.data_import.workers.spotify.SpotifyWorker import spotify_worker
from app.models import MusicProvider, Track, TrackHistory, TrackMapping
from app.utils.progress_manager import get_progress

OK = {"spotify_track_uri": "spotify:track:abc", "ts": "2026-01-01T10:00:00Z", "ms_played": 60000, "master_metadata_track_name": "Titre"}


def test_entree_valide():
    assert parse_spotify_entry(OK) == ("abc", datetime(2026, 1, 1, 10), 60000, "Titre")


def test_entrees_ignorees():
    for bad in [None, 5, "x", [], {}, {**OK, "ms_played": None}, {**OK, "ms_played": 100}, {**OK, "ms_played": "60000"},
                {**OK, "ts": "pas une date"}, {**OK, "ts": None}, {**OK, "spotify_track_uri": None}, {**OK, "spotify_track_uri": 3}]:
        assert parse_spotify_entry(bad) is None, bad
    assert parse_spotify_entry({**OK, "master_metadata_track_name": None})[3] == ""


def test_fichier():
    assert parse_spotify_file(b"[]") == []
    for bad in [b"", b"  ", b"{oups", b'{"a": 1}', b"\xff\xfe"]:
        try: parse_spotify_file(bad)
        except ValueError: continue
        raise AssertionError(bad)


def post(client, make_user, payload, raw=None):
    u = make_user(session_id="sid-s")
    client.cookies.set("session_id", "sid-s")
    content = raw if raw is not None else json.dumps(payload).encode()
    return u, client.post("/import/spotify", files=[("files", ("a.json", io.BytesIO(content), "application/json"))])


def find_route(client):
    from app.main import app
    # Schéma OpenAPI plutôt que app.routes : les FastAPI récents imbriquent les routeurs inclus.
    return [p for p in app.openapi()["paths"] if "spotify" in p and "import" in p]


def test_import_http(client, make_user, db, monkeypatch):
    async def noop(): pass
    monkeypatch.setattr(spotify_worker, "repair_metadata", noop)
    paths = find_route(client)
    assert paths, "route d'import introuvable"
    path = paths[0]

    def go(content):
        u = db.exec(select(__import__("app.models", fromlist=["User"]).User)).first() or make_user(session_id="sid-s")
        client.cookies.set("session_id", u.session_id)
        return u, client.post(path, files=[("files", ("a.json", io.BytesIO(content), "application/json"))])

    # entrées mêlées : null, malformée, deux titres à la même ms
    data = [OK, {**OK, "ms_played": None}, "n'importe quoi", {**OK, "spotify_track_uri": "spotify:track:def"}, OK]
    u, r = go(json.dumps(data).encode())
    assert r.status_code == 200, r.text
    assert r.json()["added"] == 2
    assert r.json()["duplicates"] == 1 and r.json()["skipped"] == 2
    assert get_progress(u.id) == 100
    assert len(db.exec(select(TrackHistory)).all()) == 2
    # ré-import : rien de plus
    repeat = go(json.dumps(data).encode())[1].json()
    assert repeat["added"] == 0 and repeat["duplicates"] == 3 and repeat["skipped"] == 2
    # JSON invalide / vide -> 400, progression terminée
    for raw in (b"{oups", b""):
        r = go(raw)[1]
        assert r.status_code == 400
        assert get_progress(u.id) == 100
