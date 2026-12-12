import asyncio
from datetime import datetime

from spotipy.exceptions import SpotifyOauthError

from app.data_import.spotify_enrichment import spotify_status, spotify_worker
from app.models import Album, Artist, ArtistMapping, MusicProvider, Track, TrackHistory, TrackMapping


def test_spotify_enrichment_reports_only_the_users_history(client, db, make_user, monkeypatch):
    owner = make_user(session_id="spotify-import-owner")
    other = make_user(session_id="spotify-import-other")
    artist = Artist(name="Artiste à compléter")
    db.add(artist)
    db.flush()
    album = Album(name="Album", artist_id=artist.id)
    db.add(album)
    db.flush()
    ready = Track(title="Complété", duration_ms=180000, artist_id=artist.id, album_id=album.id)
    pending = Track(title="En attente")
    missing = Track(title="Introuvable", duration_ms=0)
    other_track = Track(title="Autre utilisateur")
    db.add_all([ready, pending, missing, other_track])
    db.flush()
    db.add(ArtistMapping(provider=MusicProvider.SPOTIFY, provider_id="artist-id", artist_id=artist.id))
    for track in (ready, pending, missing, other_track):
        db.add(TrackMapping(provider=MusicProvider.SPOTIFY, provider_id=str(track.id), track_id=track.id))
    for user, track, provider in (
        (owner, ready, MusicProvider.SPOTIFY), (owner, ready, MusicProvider.SPOTIFY),
        (owner, pending, MusicProvider.SPOTIFY), (owner, missing, MusicProvider.SPOTIFY),
        (owner, other_track, MusicProvider.APPLE_MUSIC), (other, other_track, MusicProvider.SPOTIFY),
    ):
        db.add(TrackHistory(user_id=user.id, track_id=track.id, ms_played=60000,
                            played_at=datetime(2026, 12, 12), provider=provider))
    db.commit()

    path = "/import/spotify/enrichment"
    assert client.get(path).status_code == 401
    client.cookies.set("session_id", owner.session_id)
    monkeypatch.setattr(spotify_worker, "enrichment_error", None)
    monkeypatch.setattr(spotify_worker, "is_running", True)
    monkeypatch.setattr(spotify_status, "get_status", lambda: {"is_rate_limited": True, "retry_after_seconds": 12})
    status = client.get(path).json()
    assert status["state"] == "rate_limited" and status["retry_after_seconds"] == 12
    assert status["tracks"] == {"available": 1, "pending": 1, "unavailable": 1}
    assert status["artist_images"] == {"available": 0, "pending": 1, "unavailable": 0}

    async def invalid_client():
        raise SpotifyOauthError("Invalid client", error="invalid_client")

    monkeypatch.setattr(spotify_worker, "_enrich_metadata", invalid_client)
    asyncio.run(spotify_worker._process_queue())
    blocked = client.get(path).json()
    assert blocked["state"] == "blocked" and blocked["error"] == "configuration"
    assert blocked["tracks"] == status["tracks"]

    pending.duration_ms = 0
    artist.image_url = "none"
    db.add(pending)
    db.add(artist)
    db.commit()
    complete = client.get(path).json()
    assert complete["state"] == "complete" and complete["error"] is None
    assert complete["tracks"] == {"available": 1, "pending": 0, "unavailable": 2}
    assert complete["artist_images"] == {"available": 0, "pending": 0, "unavailable": 1}


def test_apple_import_counts_duplicates_and_skipped(client, make_user, monkeypatch):
    from app.data_import.apple_music import apple_music_worker

    async def no_enrichment():
        pass

    monkeypatch.setattr(apple_music_worker, "repair_metadata", no_enrichment)
    owner = make_user(session_id="apple-import-owner")
    client.cookies.set("session_id", owner.session_id)
    play = {"apple_track_id": "apple-id", "song_name": "Titre", "artist_name": "Artiste",
            "played_at": "2026-12-12T10:00:00Z", "ms_played": 60000}
    response = client.post("/import/apple", json=[play, play, {**play, "ms_played": 100}])
    assert response.status_code == 200
    assert {key: response.json()[key] for key in ("added", "duplicates", "skipped")} == {
        "added": 1, "duplicates": 1, "skipped": 1,
    }
