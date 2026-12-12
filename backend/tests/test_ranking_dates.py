from datetime import datetime

import pytest

from app.models import Album, Artist, MusicProvider, Track, TrackHistory


@pytest.mark.parametrize("scope", ["all", "my"])
def test_classement_bornes_utc_et_pagination_validees(client, db, make_user, public_cache, scope):
    user = make_user(session_id="date-ranking")
    artist = Artist(name="Artiste")
    db.add(artist)
    db.flush()
    album = Album(name="Album", artist_id=artist.id)
    db.add(album)
    db.flush()
    track = Track(title="Titre", artist_id=artist.id, album_id=album.id, duration_ms=60000)
    db.add(track)
    db.flush()
    for played_at in (
        datetime(2026, 6, 1, 23, 59, 59),
        datetime(2026, 6, 2),
        datetime(2026, 6, 2, 23, 59, 59, 999999),
        datetime(2026, 6, 3),
    ):
        db.add(TrackHistory(user_id=user.id, track_id=track.id, album_id=album.id, artist_id=artist.id,
                            ms_played=60000, provider=MusicProvider.SPOTIFY, played_at=played_at))
    db.commit()
    client.cookies.set("session_id", "date-ranking")

    for entity in ("tracks", "albums", "artists"):
        path = f"/data/{scope}/{entity}"
        params = {"date_min": "2026-06-02", "date_max": "2026-06-02"}
        response = client.get(path, params=params)
        assert response.status_code == 200
        assert [row["play_count"] for row in response.json()] == [2]
        if scope == "all":
            assert client.get(path, params=params).headers["X-FastAPI-Cache"] == "HIT"
        for invalid in (
            {"limit": -1}, {"limit": 101}, {"offset": -1}, {"offset": 2**63}, {"date_min": "inconnue"},
            {"date_min": "2026-06-03", "date_max": "2026-06-02"},
        ):
            assert client.get(path, params=invalid).status_code == 422
