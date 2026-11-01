"""Validation des mots de passe/pseudos/emails et update_account."""
from sqlmodel import select
from app.models import User
from .test_auth import flags, register_and_login, set_cookie_header


def _reg(client, **kw):
    d = {"username": "alice", "email": "a@test.fr", "password": "motdepasse1"}
    d.update(kw)
    return client.post("/auth/register", json=d)


def test_register_mot_de_passe_trop_long_422(client):
    assert _reg(client, password="a" * 129).status_code == 422
    # 60 caractères mais 120 octets UTF-8 : refusé proprement (bcrypt limite à 72 octets)
    r = _reg(client, password="é" * 60)
    assert r.status_code == 422 and "octets" in r.text
    assert _reg(client, password="é" * 36).status_code == 201  # 72 octets pile


def test_register_pseudo_limite_20(client):
    assert _reg(client, username="x" * 21).status_code == 422
    assert _reg(client, username="x" * 20).status_code == 201


def test_update_mot_de_passe_trop_long_422(client):
    register_and_login(client)
    assert client.patch("/auth/update", json={"password": "é" * 60}).status_code == 422
    assert client.patch("/auth/update", json={"password": "a" * 129}).status_code == 422


def test_update_email_invalide_422(client):
    register_and_login(client)
    assert client.patch("/auth/update", json={"email": "pas-un-email"}).status_code == 422


def test_update_email_deja_pris_409(client, db):
    _reg(client, username="bobby", email="b@test.fr")
    register_and_login(client)
    r = client.patch("/auth/update", json={"email": "b@test.fr"})
    assert r.status_code == 409 and "existe" in r.json()["detail"]
    assert db.exec(select(User).where(User.email == "a@test.fr")).first() is not None


def test_update_email_ok_et_meme_email(client):
    register_and_login(client)
    assert client.patch("/auth/update", json={"email": "a@test.fr"}).status_code == 200
    r = client.patch("/auth/update", json={"email": "new@test.fr"})
    assert r.status_code == 200 and r.json()["email"] == "new@test.fr"


def test_update_pseudo_limite_20(client):
    register_and_login(client)
    assert client.patch("/auth/update", json={"username": "x" * 21}).status_code == 422
    assert client.patch("/auth/update", json={"username": "x" * 20}).status_code == 200


def test_update_mot_de_passe_regenere_la_session(client, db):
    _, login = register_and_login(client)
    old = flags(set_cookie_header(login))["value"]
    r = client.patch("/auth/update", json={"password": "nouveaumdp1"})
    assert r.status_code == 200
    new = flags(set_cookie_header(r))["value"]
    assert new != old
    # ancienne session invalide, nouvelle valide
    assert client.get("/auth/me", cookies={"session_id": old}).status_code == 401
    assert client.get("/auth/me", cookies={"session_id": new}).status_code == 200
    client.cookies.clear()
    assert client.post("/auth/login", json={"email": "a@test.fr", "password": "nouveaumdp1"}).status_code == 200


def test_update_sans_mot_de_passe_ne_touche_pas_la_session(client):
    register_and_login(client)
    r = client.patch("/auth/update", json={"username": "nouveau"})
    assert r.status_code == 200 and set_cookie_header(r) is None
