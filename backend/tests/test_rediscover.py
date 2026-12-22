from datetime import date, datetime

import pytest
import spotipy

from app.data.my import rediscover
from app.data.my.explore import months_before
from app.models import Album, Artist, MusicProvider, Track, TrackHistory, TrackMapping


class FrozenDatetime(datetime):
    @classmethod
    def now(cls, tz=None):
        return cls(2026, 12, 12, tzinfo=tz)


@pytest.fixture
def library(db, make_user, client, monkeypatch):
    """Coupure au 12/06/2026 : « ancien » n'a que des écoutes antérieures, « recent » a une écoute après."""
    monkeypatch.setattr(rediscover, "datetime", FrozenDatetime)
    user = make_user(session_id="owner")
    other = make_user(session_id="other")
    artist = Artist(name="Bekar")
    db.add(artist)
    db.flush()
    album = Album(name="Album", artist_id=artist.id, image_url="https://img/cover.jpg")
    db.add(album)
    db.flush()
    tracks = {name: Track(title=name, artist_id=artist.id, album_id=album.id, duration_ms=180000)
              for name in ("favori", "moyen", "recent", "sans_spotify", "autre_compte")}
    db.add_all(tracks.values())
    db.flush()
    for name, track in tracks.items():
        if name != "sans_spotify":
            db.add(TrackMapping(provider=MusicProvider.SPOTIFY, provider_id=f"sp_{name}", track_id=track.id))

    def play(owner, name, when, count=1):
        for _ in range(count):
            db.add(TrackHistory(user_id=owner.id, track_id=tracks[name].id, artist_id=artist.id, album_id=album.id,
                                played_at=datetime.fromisoformat(when), provider=MusicProvider.SPOTIFY,
                                ms_played=180000))

    play(user, "favori", "2025-11-01T10:00:00", 6)
    play(user, "moyen", "2026-06-11T23:59:59", 2)
    play(user, "recent", "2025-01-01T10:00:00", 9)
    play(user, "recent", "2026-06-12T00:00:00")
    play(user, "sans_spotify", "2025-01-01T10:00:00", 9)
    play(other, "autre_compte", "2025-01-01T10:00:00", 9)
    db.commit()
    client.cookies.set("session_id", "owner")
    return tracks


def test_months_before_ramene_au_dernier_jour_du_mois():
    assert months_before(date(2026, 8, 31), 6) == date(2026, 2, 28)
    assert months_before(date(2026, 3, 15), 6) == date(2025, 9, 15)


def test_apercu_classe_par_rating_les_titres_oublies_depuis_six_mois(client, library):
    response = client.get("/data/my/rediscover-playlist")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["size"] == 30
    assert body["cutoff"] == "2026-06-12"
    assert [row["id"] for row in body["tracks"]] == [library["favori"].id, library["moyen"].id]
    first = body["tracks"][0]
    assert first | {"rating": None} == {"id": library["favori"].id, "name": "favori", "artist": "Bekar",
                                         "cover": "https://img/cover.jpg", "plays": 6, "rating": None,
                                         "last_date": "2025-11-01"}
    assert first["rating"] > body["tracks"][1]["rating"]


def test_apercu_exige_une_session(client, library):
    client.cookies.clear()
    assert client.get("/data/my/rediscover-playlist").status_code == 401


class FakeSpotify:
    def __init__(self, error=None):
        self.error = error
        self.calls = []

    def current_user_playlist_create(self, name, public=True, description=""):
        if self.error:
            raise self.error
        self.calls.append(("create", name, public, description))
        return {"id": "pl1", "external_urls": {"spotify": "https://open.spotify.com/playlist/pl1"}}

    def playlist_add_items(self, playlist_id, items):
        self.calls.append(("add", playlist_id, items))


@pytest.fixture
def spotify(monkeypatch):
    fake = FakeSpotify()

    async def fake_token(user, db):
        return "token"

    async def fake_task(func, *args, **kwargs):
        return func(*args, **kwargs)

    monkeypatch.setattr(rediscover, "get_valid_access_token", fake_token)
    monkeypatch.setattr(rediscover, "get_spotify_users_client", lambda token: fake)
    monkeypatch.setattr(rediscover, "run_spotify_task", fake_task)
    return fake


def test_creation_garde_l_ordre_et_ignore_les_titres_inutilisables(client, library, spotify):
    ids = [library[name].id for name in ("moyen", "sans_spotify", "autre_compte", "favori", "moyen")]
    response = client.post("/data/my/rediscover-playlist", json={"name": " À redécouvrir ", "track_ids": ids})
    assert response.status_code == 200, response.text
    assert response.json() == {"url": "https://open.spotify.com/playlist/pl1", "added": 2}
    assert spotify.calls == [("create", "À redécouvrir", False, ""),
                             ("add", "pl1", ["spotify:track:sp_moyen", "spotify:track:sp_favori"])]


def test_creation_sans_titre_spotify_refusee(client, library, spotify):
    response = client.post("/data/my/rediscover-playlist",
                           json={"name": "x", "track_ids": [library["sans_spotify"].id]})
    assert response.status_code == 400
    assert spotify.calls == []


@pytest.mark.parametrize(("status", "expected"), [(403, 409), (429, 429), (500, 502)])
def test_erreurs_spotify_traduites(client, library, spotify, status, expected):
    spotify.error = spotipy.exceptions.SpotifyException(status, -1, "Insufficient client scope")
    response = client.post("/data/my/rediscover-playlist", json={"name": "x", "track_ids": [library["favori"].id]})
    assert response.status_code == expected
    assert isinstance(response.json()["detail"], str)
