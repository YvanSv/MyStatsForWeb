from datetime import datetime

import pytest

from app.models import Album, Artist, MusicProvider, Track, TrackHistory


@pytest.fixture
def listened(db, make_user):
    """Alice a écouté 3 fois « 10' » et 1 fois « Poison »."""
    alice = make_user(email="alice@t.fr", display_name="Alice", slug="alice", session_id="sid-alice")
    artist = Artist(name="Laylow")
    db.add(artist); db.flush()
    album = Album(name="Mercy", artist_id=artist.id)
    db.add(album); db.flush()
    t1 = Track(title="10'", artist_id=artist.id, album_id=album.id, duration_ms=180000)
    t2 = Track(title="Poison", artist_id=artist.id, album_id=album.id, duration_ms=180000)
    db.add_all([t1, t2]); db.flush()
    for track, days in ((t1, (1, 2, 3)), (t2, (4,))):
        for day in days:
            db.add(TrackHistory(user_id=alice.id, track_id=track.id, artist_id=artist.id, album_id=album.id,
                                played_at=datetime(2026, 1, day), ms_played=180000, provider=MusicProvider.SPOTIFY))
    db.commit()
    return alice


@pytest.mark.parametrize("entity, key, expected", [
    ("tracks", "title", ["10'", "Poison"]),
    ("albums", "name", ["Mercy"]),
    ("artists", "name", ["Laylow"]),
])
def test_classement_d_un_profil_visible_sans_connexion(client, listened, entity, key, expected):
    r = client.get(f"/profile/alice/rankings/{entity}")
    assert r.status_code == 200
    assert [row[key] for row in r.json()] == expected
    meta = client.get(f"/profile/{listened.id}/rankings/{entity}/metadata")
    assert meta.status_code == 200
    assert meta.json()["max_streams"] >= 1


def test_classement_d_un_profil_garde_filtres_et_pagination(client, listened):
    rows = client.get("/profile/alice/rankings/tracks", params={"track": "poi"}).json()
    assert [r["title"] for r in rows] == ["Poison"]
    rows = client.get("/profile/alice/rankings/tracks", params={"offset": 1, "limit": 1}).json()
    assert [r["title"] for r in rows] == ["Poison"]
    assert client.get("/profile/alice/rankings/tracks", params={"limit": 500}).status_code == 422


def test_classement_d_un_profil_suit_la_permission_favorites(client, db, listened, make_user):
    listened.perms = {**listened.perms, "favorites": False}
    db.add(listened); db.commit()
    assert client.get("/profile/alice/rankings/tracks").status_code == 403
    assert client.get("/profile/alice/rankings/tracks/metadata").status_code == 403
    # Le propriétaire voit toujours les siens
    client.cookies.set("session_id", "sid-alice")
    assert client.get("/profile/alice/rankings/tracks").status_code == 200


def test_classement_d_un_profil_prive(client, db, listened):
    listened.perms = {**listened.perms, "profile": False}
    db.add(listened); db.commit()
    assert client.get("/profile/alice/rankings/albums").status_code == 403


def test_classement_d_un_profil_inconnu(client):
    assert client.get("/profile/nope/rankings/artists").status_code == 404
