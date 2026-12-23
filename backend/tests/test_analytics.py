import json
from datetime import datetime, timedelta, timezone

from sqlmodel import select

from app.analytics import clean_props, normalize_path, record_event
from app.data_import.spotify import spotify_worker
from app.models import ImportBatch, MusicProvider, UsageEvent, User, UserAccount

VISITOR = "0f8fad5b-d9cb-469f-a165-70867728950e"


def events(db, name=None):
    query = select(UsageEvent).order_by(UsageEvent.id)
    if name:
        query = query.where(UsageEvent.name == name)
    db.expire_all()
    return db.exec(query).all()


def test_normalize_path_masque_les_segments_dynamiques():
    assert normalize_path("/profile/yvan-s?tab=1#top") == "/profile/:id"
    assert normalize_path("/my/tracks/42") == "/my/tracks/:id"
    assert normalize_path("/profile/dashboard/12") == "/profile/dashboard/:id"
    assert normalize_path("/") == "/"
    assert normalize_path("") is None


def test_clean_props_garde_peu_de_valeurs_courtes():
    assert clean_props({"kind": "x" * 100, "n": 3, "ok": True, "Bad-Key": "v", "nested": {"a": 1}}) == \
        {"kind": "x" * 40, "n": 3, "ok": True}
    assert clean_props("nope") is None
    assert len(clean_props({chr(97 + i): i for i in range(20)})) == 5


def test_record_event_n_echoue_jamais(db, monkeypatch):
    def boom():
        raise RuntimeError("db down")
    monkeypatch.setattr(db, "commit", boom)
    record_event(db, "login", None)  # ne lève pas


def test_collect_enregistre_les_evenements_connus_avec_l_utilisateur(client, db, make_user):
    user = make_user(session_id="sid-ev")
    client.cookies.set("session_id", "sid-ev")
    r = client.post("/events", json={"visitor_id": VISITOR, "events": [
        {"name": "page_view", "path": "/profile/bob"},
        {"name": "search", "props": {"results": 3}},
        {"name": "hack", "path": "/"},
    ]})
    assert r.status_code == 204
    rows = events(db)
    assert [(e.name, e.path, e.user_id, e.visitor_id) for e in rows] == [
        ("page_view", "/profile/:id", user.id, VISITOR), ("search", None, user.id, VISITOR)]
    assert rows[1].props == {"results": 3}


def test_collect_anonyme_et_visitor_invalide(client, db):
    assert client.post("/events", json={"visitor_id": "pas-un-uuid", "events": [{"name": "page_view", "path": "/"}]}) \
        .status_code == 204
    [row] = events(db)
    assert row.user_id is None and row.visitor_id is None


def test_collect_refuse_les_lots_trop_gros(client):
    body = {"events": [{"name": "page_view", "path": "/"}] * 31}
    assert client.post("/events", json=body).status_code == 422


def test_inscription_connexion_deconnexion_sont_comptees(client, db):
    client.post("/auth/register", json={"username": "alice", "email": "a@test.fr", "password": "motdepasse1"})
    client.post("/auth/login", json={"email": "a@test.fr", "password": "motdepasse1"})
    client.post("/auth/logout")
    rows = events(db)
    assert [(e.name, e.props) for e in rows] == [
        ("signup", {"method": "email"}), ("login", {"method": "email"}), ("logout", None)]
    assert len({e.user_id for e in rows}) == 1


def test_suppression_du_compte_efface_ses_evenements(client, db):
    client.post("/auth/register", json={"username": "alice", "email": "a@test.fr", "password": "motdepasse1"})
    client.post("/auth/login", json={"email": "a@test.fr", "password": "motdepasse1"})
    assert client.delete("/auth/delete").status_code == 200
    assert events(db) == []


def test_import_et_annulation_sont_comptes(client, db, make_user, monkeypatch):
    async def no_worker():
        pass
    monkeypatch.setattr(spotify_worker, "repair_metadata", no_worker)
    user = make_user(session_id="sid-imp")
    client.cookies.set("session_id", "sid-imp")
    play = {"spotify_track_uri": "spotify:track:abc", "ts": "2026-06-10T10:00:00Z", "ms_played": 60000}
    client.post("/import/spotify", files=[("files", ("a.json", json.dumps([play]), "application/json"))])
    batch = client.get("/import/batches").json()["batches"][0]
    client.delete(f"/import/batches/{batch['id']}")
    rows = events(db)
    assert [(e.name, e.props, e.user_id) for e in rows] == [
        ("import", {"provider": "spotify", "added": 1}, user.id),
        ("import_undo", {"provider": "spotify", "removed": 1}, user.id)]


def test_kpi_reserve_aux_admins(client, make_user):
    make_user(session_id="sid-u")
    client.cookies.set("session_id", "sid-u")
    assert client.get("/admin/kpi").status_code == 403


def test_kpi_agrege_sans_donnee_personnelle(client, db, make_user):
    admin = make_user(isadmin=True, session_id="sid-admin", email="admin@test.fr", display_name="Secret Name")
    bob = make_user(email="bob@test.fr", display_name="Bobby", slug="bobby")
    make_user(email="idle@test.fr")
    db.add(UserAccount(provider=MusicProvider.SPOTIFY, provider_user_id="sp-bob", user_id=bob.id))
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    db.add(ImportBatch(user_id=bob.id, key="k1", provider=MusicProvider.SPOTIFY, created_at=now))
    db.add_all([
        UsageEvent(name="signup", user_id=bob.id, created_at=now - timedelta(days=2)),
        UsageEvent(name="page_view", path="/my", user_id=bob.id, created_at=now - timedelta(hours=2)),
        UsageEvent(name="page_view", path="/my", user_id=admin.id, created_at=now - timedelta(hours=1)),
        UsageEvent(name="page_view", path="/", visitor_id=VISITOR, created_at=now),
        UsageEvent(name="playlist_create", user_id=bob.id, props={"kind": "rediscover"}, created_at=now),
        UsageEvent(name="page_view", path="/old", user_id=bob.id, created_at=now - timedelta(days=60)),
    ])
    db.commit()
    client.cookies.set("session_id", "sid-admin")

    r = client.get("/admin/kpi?days=7")
    assert r.status_code == 200
    data = r.json()
    assert data["totals"] == {"users": 3, "signups": 1, "spotify_linked": 1, "importers": 1,
                              "playlist_creators": 1, "active_users": 2, "visitors": 1, "page_views": 3}
    assert data["activity"]["wau"] == 2
    assert len(data["daily"]) == 7 and sum(d["page_views"] for d in data["daily"]) == 3
    assert data["pages"][0] == {"path": "/my", "views": 2, "users": 2}
    assert {f["name"]: f["count"] for f in data["features"]} == {"signup": 1, "playlist_create": 1}
    assert [s["users"] for s in data["funnel"]] == [3, 1, 1, 1, 2]
    by_email = {u["email"]: u for u in data["users"]}
    assert by_email["bob@test.fr"]["spotify"] is True and by_email["bob@test.fr"]["imports"] == 1
    assert by_email["idle@test.fr"]["events"] == 0
    text = r.text
    for secret in ("Secret Name", "Bobby", "bobby", VISITOR, "sp-bob"):
        assert secret not in text
