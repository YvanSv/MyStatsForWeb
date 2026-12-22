from types import SimpleNamespace

from app.profile import profile_data


def test_tops_spotify_respectent_la_confidentialite_des_stats(client, make_user, monkeypatch):
    async def get_token(*_):
        return "mock"

    async def spotify_call(func, **_):
        return func()

    spotify = SimpleNamespace(
        current_user_top_tracks=lambda: {"items": []},
        current_user_top_artists=lambda: {"items": [{"name": "Artiste", "images": []}]},
    )
    monkeypatch.setattr(profile_data, "get_valid_access_token", get_token)
    monkeypatch.setattr(profile_data, "get_spotify_users_client", lambda _: spotify)
    monkeypatch.setattr(profile_data, "run_spotify_task", spotify_call)
    make_user(slug="stats-privees", session_id="owner", perms={"profile": True, "stats": False})

    path = "/profile/tops/stats-privees"
    assert client.get(path).json() == {"top_track": None, "top_artist": None}

    client.cookies.set("session_id", "owner")
    assert client.get(path).json()["top_artist"]["name"] == "Artiste"


def test_tops_spotify_renvoient_les_ids_de_la_base_pour_les_pages_de_detail(client, db, make_user, monkeypatch):
    from app.models import Album, Artist, ArtistMapping, MusicProvider, Track, TrackMapping

    async def get_token(*_):
        return "mock"

    async def spotify_call(func, **_):
        return func()

    artist = Artist(name="Tame Impala")
    db.add(artist); db.flush()
    album = Album(name="Currents", artist_id=artist.id)
    db.add(album); db.flush()
    track = Track(title="Let It Happen", artist_id=artist.id, album_id=album.id)
    db.add(track); db.flush()
    db.add_all([TrackMapping(provider=MusicProvider.SPOTIFY, provider_id="sp-track", track_id=track.id),
                ArtistMapping(provider=MusicProvider.SPOTIFY, provider_id="sp-artist", artist_id=artist.id)])
    db.commit()

    spotify_track = {"id": "sp-track", "name": "Let It Happen", "popularity": 86,
                     "artists": [{"name": "Tame Impala"}], "album": {"name": "Currents", "images": []}}
    spotify = SimpleNamespace(
        current_user_top_tracks=lambda: {"items": [spotify_track]},
        current_user_top_artists=lambda: {"items": [{"id": "sp-artist", "name": "Tame Impala", "images": []}]},
    )
    monkeypatch.setattr(profile_data, "get_valid_access_token", get_token)
    monkeypatch.setattr(profile_data, "get_spotify_users_client", lambda _: spotify)
    monkeypatch.setattr(profile_data, "run_spotify_task", spotify_call)
    make_user(slug="tops-ids")

    body = client.get("/profile/tops/tops-ids").json()
    assert {k: body["top_track"][k] for k in ("id", "album_id", "artist_id")} == {
        "id": track.id, "album_id": album.id, "artist_id": artist.id}
    assert body["top_artist"]["id"] == artist.id

    # Absent de la base : pas d'id, la bannière reste affichée
    spotify_track["id"] = "inconnu"
    spotify.current_user_top_artists = lambda: {"items": [{"id": "inconnu", "name": "X", "images": []}]}
    body = client.get("/profile/tops/tops-ids").json()
    assert (body["top_track"]["id"], body["top_track"]["artist_id"], body["top_artist"]["id"]) == (None, None, None)
