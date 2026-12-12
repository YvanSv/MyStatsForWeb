import asyncio

import httpx
import pytest
from sqlmodel import select

from app.data_import.workers.spotify.utils import spotify_token
from app.models import MusicProvider, User, UserAccount


@pytest.fixture
def spotify_session(client, db, make_user, monkeypatch):
    user = make_user(slug="spotify-test", session_id="spotify-session")
    db.add(UserAccount(
        user_id=user.id, provider=MusicProvider.SPOTIFY, provider_user_id="spotify-test",
        refresh_token="existing-token",
    ))
    db.commit()
    client.cookies.set("session_id", "spotify-session")
    monkeypatch.setenv("SPOTIFY_CLIENT_ID", "test-id")
    monkeypatch.setenv("SPOTIFY_CLIENT_SECRET", "test-secret")
    return client


def _token_reply(monkeypatch, response):
    original_client = httpx.AsyncClient
    transport = httpx.MockTransport(lambda _: response)
    monkeypatch.setattr(spotify_token.httpx, "AsyncClient", lambda: original_client(transport=transport))


def test_jeton_revoque_demande_reconnexion_sans_supprimer_la_session(spotify_session, monkeypatch):
    _token_reply(monkeypatch, httpx.Response(400, json={"error": "invalid_grant"}))
    client = spotify_session
    for response in (client.get("/data/my/refresh"), client.put("/data/my/currently-playing/pause")):
        assert response.status_code == 409
        assert "Reconnecte" in response.json()["detail"]
    assert client.get("/data/my/currently-playing").json() == {"is_listening": False, "data": None}
    assert client.get("/profile/tops/spotify-test").json() == {"top_track": None, "top_artist": None}
    assert client.get("/auth/me").status_code == 200


@pytest.mark.parametrize("response", [
    httpx.Response(503, text="incident"),
    httpx.Response(200, json={"access_token": "candidate", "expires_in": None}),
])
def test_reponse_spotify_inutilisable_renvoie_502_sans_modifier_les_jetons(spotify_session, db, monkeypatch, response):
    _token_reply(monkeypatch, response)
    assert spotify_session.get("/data/my/refresh").status_code == 502
    account = db.exec(select(UserAccount)).one()
    assert account.access_token is None
    assert account.refresh_token == "existing-token"


def test_renouvellement_enregistre_les_nouveaux_jetons(spotify_session, db, monkeypatch):
    _token_reply(monkeypatch, httpx.Response(200, json={
        "access_token": "new-access", "expires_in": 3600, "refresh_token": "new-refresh",
    }))
    user_id = db.exec(select(UserAccount)).one().user_id
    refreshed = asyncio.run(spotify_token.get_valid_access_token(db.get(User, user_id), db))
    assert refreshed == "new-access"
    account = db.exec(select(UserAccount)).one()
    assert account.access_token == "new-access" and account.refresh_token == "new-refresh"
