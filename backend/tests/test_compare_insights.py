from datetime import datetime

import pytest

from app.models import Album, Artist, MusicProvider, Track, TrackHistory

PERIODS = {"start_a": "2026-06-01", "end_a": "2026-06-07", "start_b": "2026-06-08", "end_b": "2026-06-14"}


@pytest.fixture
def plays(db, make_user, client):
    user = make_user(session_id="insights-owner")
    other = make_user(session_id="insights-other")
    artist, newcomer = Artist(name="Bekar"), Artist(name="Nouvelle")
    db.add_all([artist, newcomer])
    db.flush()
    album = Album(name="Album", artist_id=artist.id, image_url="cover.jpg")
    db.add(album)
    db.flush()
    kept = Track(title="Gardé", artist_id=artist.id, album_id=album.id, duration_ms=200000)
    dropped = Track(title="Abandonné", artist_id=artist.id, album_id=album.id, duration_ms=200000)
    fresh = Track(title="Nouveau", artist_id=newcomer.id, duration_ms=100000)
    db.add_all([kept, dropped, fresh])
    db.flush()

    def play(track, when, ms=100000, owner=user):
        db.add(TrackHistory(user_id=owner.id, track_id=track.id, artist_id=track.artist_id, album_id=track.album_id,
                            played_at=datetime.fromisoformat(when), provider=MusicProvider.SPOTIFY, ms_played=ms))

    play(kept, "2026-05-01T10:00:00")  # écouté avant A : pas une découverte de A
    # Période A : lundi 1er juin, une session de 2 écoutes à 10 h, une autre à 22 h
    play(kept, "2026-06-01T10:00:00")
    play(dropped, "2026-06-01T10:05:00")
    play(dropped, "2026-06-01T22:00:00")
    # Période B : samedi 13 juin, une seule session le soir
    play(kept, "2026-06-13T21:00:00")
    play(fresh, "2026-06-13T21:03:00", ms=100000)
    play(fresh, "2026-06-13T21:06:00", ms=100000)
    play(fresh, "2026-06-13T21:09:00", ms=50000, owner=other)
    db.commit()
    client.cookies.set("session_id", "insights-owner")
    return kept, dropped, fresh


def test_insights_moments_tops_habits_continuity(client, plays):
    kept, dropped, fresh = plays
    response = client.get("/data/my/compare/insights", params=PERIODS)
    assert response.status_code == 200, response.text
    body = response.json()

    hourly = body["moments"]["hourly"]
    assert hourly["a"][10] == 2 and hourly["a"][22] == 1 and sum(hourly["a"]) == 3
    assert hourly["b"][21] == 3 and sum(hourly["b"]) == 3
    assert body["moments"]["weekdays"]["a"] == [3, 0, 0, 0, 0, 0, 0]
    assert body["moments"]["weekdays"]["b"] == [0, 0, 0, 0, 0, 3, 0]

    tracks = body["tops"]["tracks"]
    assert [row["name"] for row in tracks["a"]] == ["Abandonné", "Gardé"]
    assert tracks["a"][0]["share"] == pytest.approx(2 / 3, abs=1e-3) and tracks["a"][0]["other_rank"] is None
    assert tracks["a"][0]["image"] == "cover.jpg" and tracks["a"][0]["artist"] == "Bekar"
    assert tracks["a"][0]["artist_id"] == kept.artist_id and tracks["a"][0]["album_id"] == kept.album_id
    assert tracks["a"][0]["album"] == "Album" and tracks["b"][0]["album"] is None
    assert body["tops"]["albums"]["a"][0]["artist_id"] == kept.artist_id and "artist_id" not in body["tops"]["artists"]["a"][0]
    assert [(row["name"], row["rank"], row["other_rank"]) for row in tracks["b"]] == [("Nouveau", 1, None), ("Gardé", 2, 2)]
    assert [row["name"] for row in body["tops"]["artists"]["b"]] == ["Nouvelle", "Bekar"]
    assert body["tops"]["albums"]["a"][0]["plays"] == 3

    a, b = body["habits"]["a"], body["habits"]["b"]
    assert a["sessions"] == 2 and a["avg_session_ms"] == 150000
    assert b["sessions"] == 1 and b["avg_session_ms"] == 300000
    assert a["discovery_share"] == pytest.approx(2 / 3, abs=1e-3)
    assert b["discovery_share"] == pytest.approx(2 / 3, abs=1e-3)
    assert a["top10_share"] == 1.0
    assert a["completion"] == 0.5 and b["completion"] == pytest.approx(300000 / 400000)

    continuity = body["continuity"]
    assert continuity["kept_share"] == pytest.approx(1 / 3, abs=1e-3) and continuity["common_tracks"] == 1
    assert [(row["name"], row["plays"]) for row in continuity["dropped"]] == [("Abandonné", 2)]
    assert continuity["dropped"][0]["album"] == "Album" and continuity["dropped"][0]["artist_id"] == dropped.artist_id
    assert [(row["name"], row["plays"]) for row in continuity["new_favorites"]] == [("Nouveau", 2)]


def test_insights_empty_period_and_validation(client, plays):
    body = client.get("/data/my/compare/insights", params={**PERIODS, "start_b": "2027-01-01", "end_b": "2027-01-02"}).json()
    assert sum(body["moments"]["hourly"]["b"]) == 0 and body["tops"]["tracks"]["b"] == []
    assert body["habits"]["b"] == {"discovery_share": None, "top10_share": None, "completion": None,
                                   "sessions": 0, "avg_session_ms": None}
    paris = client.get("/data/my/compare/insights", params=PERIODS, headers={"X-Timezone": "Europe/Paris"}).json()
    assert paris["moments"]["hourly"]["a"][12] == 2 and paris["moments"]["hourly"]["a"][0] == 1
    assert paris["moments"]["weekdays"]["a"] == [2, 1, 0, 0, 0, 0, 0]
    assert body["continuity"]["kept_share"] is None and body["continuity"]["new_favorites"] == []
    assert client.get("/data/my/compare/insights", params={**PERIODS, "end_a": "2026-05-01"}).status_code == 422
    client.cookies.clear()
    assert client.get("/data/my/compare/insights", params=PERIODS).status_code == 401
