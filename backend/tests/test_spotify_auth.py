"""Cookies posés par le flux Spotify. Aucun appel réseau : httpx.AsyncClient est remplacé par un faux."""
from sqlmodel import select
from app.auth import spotify_auth
from app.auth.utils import auth_utils
from app.models import MusicProvider, User, UserAccount
from .test_auth import flags, set_cookie_header


class FakeResp:
    def __init__(self, data, status=200):
        self._d, self.status_code = data, status

    def json(self):
        return self._d


class FakeClient:
    async def __aenter__(self):
        return self

    async def __aexit__(self, *a):
        return False

    async def post(self, *a, **k):
        return FakeResp({"access_token": "at", "refresh_token": "rt", "expires_in": 3600})

    async def get(self, *a, **k):
        return FakeResp({"id": "sp1", "email": "sp@test.fr", "display_name": "Spo"})


def test_spotify_login_pose_state_cookie_et_parametre(client, monkeypatch):
    from urllib.parse import parse_qs, urlparse
    for prod in (False, True):
        monkeypatch.setattr(auth_utils, "IS_PRODUCTION", prod)
        r = client.get("/auth/spotify-login", follow_redirects=False)
        assert r.status_code in (302, 307)
        assert r.headers["location"].startswith("https://accounts.spotify.com/authorize?")
        qs = parse_qs(urlparse(r.headers["location"]).query)
        f = flags(set_cookie_header(r, "spotify_auth_state"))
        assert len(f["value"]) >= 32 and qs["state"] == [f["value"]]
        assert f["httponly"] is True and f["samesite"].lower() == "lax" and ("secure" in f) is prod
        # Racine : le retour de Spotify peut arriver par le relais du site (/api/auth/callback)
        assert f["max-age"] == "600" and f["path"] == "/"


def test_spotify_login_state_different_a_chaque_appel(client):
    a = flags(set_cookie_header(client.get("/auth/spotify-login", follow_redirects=False), "spotify_auth_state"))
    b = flags(set_cookie_header(client.get("/auth/spotify-login", follow_redirects=False), "spotify_auth_state"))
    assert a["value"] != b["value"]


def _callback(client, monkeypatch, prod, state="s1", cookie="s1", cookies=None):
    monkeypatch.setattr(auth_utils, "IS_PRODUCTION", prod)
    monkeypatch.setattr(spotify_auth.httpx, "AsyncClient", FakeClient)
    jar = dict(cookies or {})
    if cookie is not None:
        jar["spotify_auth_state"] = cookie
    url = "/auth/callback?code=abc" + (f"&state={state}" if state is not None else "")
    client.cookies.clear()
    return client.get(url, follow_redirects=False, cookies=jar)


def test_callback_state_absent_ou_different_refuse(client, db, monkeypatch):
    for state, cookie in ((None, "s1"), ("s1", None), ("x", "s1")):
        r = _callback(client, monkeypatch, False, state=state, cookie=cookie)
        assert r.status_code in (302, 307)
        assert r.headers["location"].endswith("/auth?error=invalid_state")
        assert set_cookie_header(r) is None
    assert db.exec(select(User)).first() is None


def test_callback_supprime_le_cookie_state(client, monkeypatch):
    r = _callback(client, monkeypatch, False)
    h = set_cookie_header(r, "spotify_auth_state")
    assert h is not None and "Max-Age=0" in h


def test_callback_liaison_compte_connecte_exige_le_state(client, db, make_user, monkeypatch):
    u = make_user(session_id="sess-1")
    r = _callback(client, monkeypatch, False, state="x", cookie="s1", cookies={"session_id": "sess-1"})
    assert r.headers["location"].endswith("error=invalid_state")
    r = _callback(client, monkeypatch, False, cookies={"session_id": "sess-1"})
    assert r.headers["location"].endswith("/account?linked=true")
    assert len(db.exec(select(UserAccount).where(UserAccount.user_id == u.id)).all()) == 1


def test_callback_email_existant_non_lie_refuse(client, db, make_user, monkeypatch):
    # Non connecté + email Spotify = compte existant : plus de fusion automatique
    u = make_user(email="sp@test.fr", password_hash="x", session_id="old")
    r = _callback(client, monkeypatch, False)
    assert r.headers["location"].endswith("/auth?error=spotify_email_already_registered")
    assert set_cookie_header(r) is None
    db.refresh(u)
    assert u.session_id == "old"
    assert db.exec(select(UserAccount)).first() is None


def test_callback_compte_deja_lie_se_connecte(client, db, make_user, monkeypatch):
    u = make_user(email="sp@test.fr", session_id="old")
    db.add(UserAccount(provider=MusicProvider.SPOTIFY, provider_user_id="sp1", user_id=u.id))
    db.commit()
    r = _callback(client, monkeypatch, False)
    assert r.headers["location"].endswith("/")
    assert flags(set_cookie_header(r))["value"] == "old"


def test_callback_display_name_null(client, db, monkeypatch):
    class NullName(FakeClient):
        async def get(self, *a, **k):
            return FakeResp({"id": "sp1", "email": "jean.d@test.fr", "display_name": None})
    monkeypatch.setattr(auth_utils, "IS_PRODUCTION", False)
    monkeypatch.setattr(spotify_auth.httpx, "AsyncClient", NullName)
    r = client.get("/auth/callback?code=abc&state=s", follow_redirects=False, cookies={"spotify_auth_state": "s"})
    assert r.status_code in (302, 307)
    assert db.exec(select(User)).one().display_name == "jean.d"


def test_callback_cookie_session_dev(client, db, monkeypatch):
    r = _callback(client, monkeypatch, False)
    assert r.status_code in (302, 307)
    f = flags(set_cookie_header(r))
    assert f["httponly"] is True and f["samesite"].lower() == "lax" and "secure" not in f
    assert f["max-age"] == str(3600 * 24 * 30) and f["path"] == "/"
    user = db.exec(select(User)).one()
    assert f["value"] == user.session_id and len(user.session_id) == 36


def test_callback_cookie_session_prod(client, monkeypatch):
    f = flags(set_cookie_header(_callback(client, monkeypatch, True)))
    assert f["samesite"].lower() == "none" and f["secure"] is True


def test_callback_compte_les_inscriptions_connexions_et_liaisons(client, db, make_user, monkeypatch):
    from app.models import UsageEvent

    def names():
        db.expire_all()
        return [(e.name, e.props) for e in db.exec(select(UsageEvent).order_by(UsageEvent.id)).all()]

    _callback(client, monkeypatch, False)  # nouveau compte via Spotify
    assert names() == [("signup", {"method": "spotify"}), ("spotify_link", None)]
    _callback(client, monkeypatch, False)  # compte déjà lié : simple connexion
    assert names()[2:] == [("login", {"method": "spotify"})]
    make_user(session_id="sess-2", email="other@test.fr")
    db.exec(select(UserAccount)).one()  # le compte Spotify reste lié au premier utilisateur
    u = make_user(session_id="sess-3", email="third@test.fr")
    db.delete(db.exec(select(UserAccount)).one())
    db.commit()
    _callback(client, monkeypatch, False, cookies={"session_id": "sess-3"})  # liaison depuis un compte connecté
    assert names()[3:] == [("spotify_link", None)]
    assert db.exec(select(UsageEvent).where(UsageEvent.name == "spotify_link")).all()[-1].user_id == u.id
