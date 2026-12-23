from datetime import datetime

import pytest

from app.data.my import explore
from app.models import Album, Artist, MusicProvider, Track, TrackHistory


@pytest.fixture
def library(db, make_user, client):
    user = make_user(session_id="library-owner")
    visitor = make_user(session_id="library-visitor")
    artist = Artist(name="Bekar")
    private = Artist(name="Artiste d’un autre compte")
    db.add_all([artist, private])
    db.flush()
    album = Album(name="Album de test", artist_id=artist.id)
    db.add(album)
    db.flush()
    song = Track(title="Titre de test", artist_id=artist.id, album_id=album.id)
    outside = Track(title="Titre d’un autre compte", artist_id=private.id)
    db.add_all([song, outside])
    db.flush()
    for played_at, provider in [("2025-12-10T12:00:00", MusicProvider.SPOTIFY), ("2025-12-11T12:00:00", MusicProvider.SPOTIFY),
                                ("2026-06-05T12:00:00", MusicProvider.SPOTIFY), ("2026-06-06T12:00:00", MusicProvider.APPLE_MUSIC),
                                ("2026-06-06T13:00:00", MusicProvider.APPLE_MUSIC)]:
        db.add(TrackHistory(user_id=user.id, track_id=song.id, artist_id=artist.id, album_id=album.id,
                            played_at=datetime.fromisoformat(played_at), provider=provider, ms_played=120000))
    db.add(TrackHistory(user_id=visitor.id, track_id=outside.id, artist_id=private.id, played_at=datetime(2026, 6, 6),
                        provider=MusicProvider.SPOTIFY, ms_played=60000))
    db.commit()
    client.cookies.set("session_id", "library-owner")
    return user, song, artist


def test_journal_affiche_le_calendrier_et_filtre_les_ecoutes(client, library):
    result = client.get("/data/my/journal", params={"month": "2026-06-01", "start": "2026-06-06", "end": "2026-06-06",
                                                      "artist": "bekar", "provider": "APPLE_MUSIC"})
    assert result.status_code == 200, result.text
    body = result.json()
    assert body["calendar"] == {"2026-06-06": 2}
    assert [row["provider"] for row in body["plays"]] == ["APPLE_MUSIC", "APPLE_MUSIC"]
    assert [row["track"]["id"] for row in body["plays"]] == [library[1].id] * 2
    assert body["plays"][0]["played_at"] > body["plays"][1]["played_at"]


def test_search_est_prive_et_regroupe_les_types(client, library):
    result = client.get("/data/my/search", params={"q": "test"})
    assert result.status_code == 200, result.text
    assert {row["type"] for row in result.json()} == {"track", "album"}
    assert client.get("/data/my/search", params={"q": "autre compte"}).json() == []
    client.cookies.clear()
    assert client.get("/data/my/search", params={"q": "test"}).status_code == 401


def test_compare_periodes_et_variation_artiste(client, library):
    response = client.get("/data/my/compare", params={"start_a": "2026-06-05", "end_a": "2026-06-05",
                                                       "start_b": "2026-06-06", "end_b": "2026-06-07"})
    assert response.status_code == 200, response.text
    body = response.json()
    assert [day["plays"] for day in body["a"]] == [1]
    assert [day["plays"] for day in body["b"]] == [2, 0]
    assert body["up"] == [{"id": library[2].id, "name": "Bekar", "a": 1, "b": 2, "delta": 1}]
    assert body["down"] == []

    assert body["distinct"] == {
        "a": {"tracks": 1, "albums": 1, "artists": 1},
        "b": {"tracks": 1, "albums": 1, "artists": 1},
    }
    assert body["track_changes"] == {
        "up": [{"id": library[1].id, "name": "Titre de test", "artist": "Bekar", "artist_id": library[1].artist_id,
                "album": "Album de test", "album_id": library[1].album_id, "a": 1, "b": 2, "delta": 1}],
        "down": [],
    }
    assert body["album_changes"] == {
        "up": [{"id": library[1].album_id, "name": "Album de test", "artist": "Bekar", "artist_id": library[1].artist_id, "a": 1, "b": 2, "delta": 1}],
        "down": [],
    }


def test_compare_handles_overlapping_periods_and_an_empty_period(client, library):
    def compare(start_a, end_a):
        response = client.get("/data/my/compare", params={
            "start_a": start_a, "end_a": end_a,
            "start_b": "2026-06-06", "end_b": "2026-06-06",
        })
        assert response.status_code == 200, response.text
        return response.json()

    overlap = compare("2026-06-05", "2026-06-06")
    assert overlap["distinct"]["a"] == overlap["distinct"]["b"]
    assert overlap["track_changes"]["down"][0]["delta"] == -1
    assert overlap["album_changes"]["down"][0]["delta"] == -1

    empty = compare("2026-06-07", "2026-06-07")
    assert empty["distinct"]["a"] == {"tracks": 0, "albums": 0, "artists": 0}
    assert empty["track_changes"]["up"][0]["delta"] == 2


def test_compare_counts_only_first_plays_as_discoveries(client, library, db):
    user, song, _ = library
    bonus = Track(title="Nouveau titre sur un ancien album", album_id=song.album_id, artist_id=song.artist_id)
    db.add(bonus)
    db.flush()
    for day in (5, 6):
        db.add(TrackHistory(user_id=user.id, track_id=bonus.id, played_at=datetime(2026, 6, day), ms_played=60000,
                            provider=MusicProvider.SPOTIFY))
    db.commit()
    response = client.get("/data/my/compare", params={
        "start_a": "2026-06-05", "end_a": "2026-06-05",
        "start_b": "2026-06-06", "end_b": "2026-06-06",
    })
    assert response.status_code == 200, response.text
    assert response.json()["discoveries"] == {
        "a": {"tracks": 1, "albums": 0, "artists": 0},
        "b": {"tracks": 0, "albums": 0, "artists": 0},
    }


def test_memories_retrouve_le_titre_d_il_y_a_un_an(client, library, monkeypatch):
    class FrozenDatetime(datetime):
        @classmethod
        def now(cls, tz=None):
            return cls(2026, 12, 12, tzinfo=tz)

    monkeypatch.setattr(explore, "datetime", FrozenDatetime)
    result = client.get("/data/my/memories")
    assert result.status_code == 200, result.text
    assert result.json()["anniversary"] == [
        {"id": library[1].id, "name": "Titre de test", "plays": 2, "last_date": "2025-12-11", "artist": "Bekar", "image": None},
    ]


@pytest.fixture
def forgotten(db, make_user, client, monkeypatch):
    """12/12/2026 : souvenirs de la semaine du 06 au 12/12/2025. Garo a été retiré de Spotify."""
    from app.data.my import spotify_availability
    from app.models import TrackMapping

    class FrozenDatetime(datetime):
        @classmethod
        def now(cls, tz=None):
            return cls(2026, 12, 12, tzinfo=tz)

    monkeypatch.setattr(explore, "datetime", FrozenDatetime)
    user = make_user(session_id="forgetful")
    artist = Artist(name="LVZ")
    db.add(artist)
    db.flush()
    tracks = {}
    for title, spotify_id in [("Garo", "sp_garo"), ("Side", "sp_side"), ("Démons", "sp_demons")]:
        tracks[title] = Track(title=title, artist_id=artist.id)
        db.add(tracks[title])
        db.flush()
        db.add(TrackMapping(provider=MusicProvider.SPOTIFY, provider_id=spotify_id, track_id=tracks[title].id))
        for day in (1, 2):
            db.add(TrackHistory(user_id=user.id, track_id=tracks[title].id, artist_id=artist.id,
                                played_at=datetime(2025, 12, 9 + day), provider=MusicProvider.SPOTIFY, ms_played=120000))
    db.commit()
    client.cookies.set("session_id", "forgetful")

    calls = []

    class Catalog:
        def tracks(self, ids, market=None):
            calls.append((list(ids), market))
            return {"tracks": [None if i == "sp_garo" else {"id": i, "is_playable": True} for i in ids]}

    async def token(user, db):
        return "token"

    async def task(func, *args, **kwargs):
        return func(*args, **kwargs)

    monkeypatch.setattr(spotify_availability, "get_valid_access_token", token)
    monkeypatch.setattr(spotify_availability, "get_spotify_users_client", lambda token: Catalog())
    monkeypatch.setattr(spotify_availability, "run_spotify_task", task)
    return user, artist, tracks, calls


def names(response, key="anniversary"):
    return sorted(row["name"] for row in response.json()[key])


def test_memories_ecarte_un_titre_retire_de_spotify_si_tout_vient_de_spotify(client, forgotten):
    response = client.get("/data/my/memories")
    assert response.status_code == 200, response.text
    assert names(response) == ["Démons", "Side"]
    assert forgotten[3] and all(market == "from_token" for _, market in forgotten[3])


def test_memories_garde_un_titre_retire_de_spotify_si_une_autre_source_est_importee(client, db, forgotten):
    user, artist, tracks, calls = forgotten
    # Une écoute Apple Music : l'utilisateur peut encore écouter Garo ailleurs
    db.add(TrackHistory(user_id=user.id, track_id=tracks["Side"].id, artist_id=artist.id,
                        played_at=datetime(2025, 4, 1), provider=MusicProvider.APPLE_MUSIC, ms_played=120000))
    db.commit()
    assert names(client.get("/data/my/memories")) == ["Démons", "Garo", "Side"]
    assert calls == []


def test_memories_un_seul_exemplaire_d_un_morceau_ecoute_sous_deux_versions(client, db, forgotten):
    user, artist, tracks, _ = forgotten
    reedition = Track(title="side", artist_id=artist.id)
    db.add(reedition)
    db.flush()
    db.add(TrackHistory(user_id=user.id, track_id=reedition.id, artist_id=artist.id,
                        played_at=datetime(2025, 12, 8), provider=MusicProvider.SPOTIFY, ms_played=120000))
    db.commit()
    response = client.get("/data/my/memories")
    assert names(response) == ["Démons", "Side"]
    assert "forgotten" not in response.json()
