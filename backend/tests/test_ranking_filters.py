from datetime import datetime

import pytest

from app.models import Album, Artist, MusicProvider, Track, TrackHistory


@pytest.mark.parametrize("scope", ["all", "my"])
def test_filtres_classement_selectionnent_les_bonnes_relations(client, db, make_user, public_cache, scope):
    owner = make_user(session_id="test-ranking")
    for name in ("Alpha", "Beta"):
        artist = Artist(name=name)
        db.add(artist)
        db.flush()
        album = Album(name=f"Album {name}", artist_id=artist.id)
        db.add(album)
        db.flush()
        track = Track(title=f"Titre {name}", artist_id=artist.id, album_id=album.id, duration_ms=60000)
        db.add(track)
        db.flush()
        db.add(TrackHistory(user_id=owner.id, track_id=track.id, ms_played=60000,
                            played_at=datetime(2026, 6, 1), provider=MusicProvider.SPOTIFY))
    db.commit()
    client.cookies.set("session_id", "test-ranking")

    tracks = f"/data/{scope}/tracks"
    albums = f"/data/{scope}/albums"
    for response, key, expected in (
        (client.get(tracks, params={"artist": "alpha"}), "title", "Titre Alpha"),
        (client.get(tracks, params={"album": "beta"}), "title", "Titre Beta"),
        (client.get(albums, params={"artist": "beta"}), "name", "Album Beta"),
    ):
        assert response.status_code == 200
        assert [(row[key], row["play_count"]) for row in response.json()] == [(expected, 1)]
