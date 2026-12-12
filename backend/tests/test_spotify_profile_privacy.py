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
