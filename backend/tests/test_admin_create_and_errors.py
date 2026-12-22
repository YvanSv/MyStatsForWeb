from datetime import datetime

import pytest

from app.models import CreateRequest, MusicProvider, Track, TrackHistory


@pytest.fixture
def admin(client, make_user):
    make_user(isadmin=True, session_id="sid-admin")
    client.cookies.set("session_id", "sid-admin")
    return client


def hist(db, user_id, track_id, ms):
    h = TrackHistory(played_at=datetime(2024, 1, 1), ms_played=ms, provider=MusicProvider.SPOTIFY, user_id=user_id, track_id=track_id)
    db.add(h)
    return h


def test_non_admin_refuse(client, make_user):
    make_user(session_id="sid-u")
    client.cookies.set("session_id", "sid-u")
    assert client.get("/admin/create-requests").status_code == 403
    assert client.get("/admin/errors").status_code == 403
    assert client.post("/admin/errors/normalize").status_code == 403


def test_limit_plafonne(admin):
    assert admin.get("/admin/create-requests?limit=100000").status_code == 422
    assert admin.get("/admin/create-requests?limit=0").status_code == 422
    assert admin.get("/admin/create-requests?limit=100").status_code == 200


def test_liste_avec_track_supprimee_et_count(admin, db, make_user):
    u = make_user()
    t = Track(title="A", duration_ms=1000)
    db.add(t); db.commit()
    hist(db, u.id, t.id, 10); hist(db, u.id, t.id, 20)
    db.add(CreateRequest(track_id=t.id, match_data={}))
    db.add(CreateRequest(track_id=9999, match_data={}))
    db.commit()
    r = admin.get("/admin/create-requests")
    assert r.status_code == 200
    data = r.json()
    assert len(data) == 2
    assert data[0]["history_count"] == 2 and data[0]["track"]["title"] == "A"
    assert data[1]["track"] is None and data[1]["history_count"] == 0


def make_cr(db, match_data, track=True):
    t = Track(title="A", duration_ms=1000)
    db.add(t); db.commit()
    cr = CreateRequest(track_id=t.id if track else 9999, match_data=match_data)
    db.add(cr); db.commit()
    return cr.id


S = {"suggestions": [{"title": "New", "artist": "Art"}]}


@pytest.mark.parametrize("idx,code", [(-1, 422), (1, 422), (5, 422)])
def test_resolve_master_index_invalide(admin, db, idx, code):
    cr_id = make_cr(db, S)
    r = admin.post(f"/admin/create-requests/{cr_id}/resolve", json={"approve": True, "master_index": idx})
    assert r.status_code == code
    assert db.get(CreateRequest, cr_id) is not None


@pytest.mark.parametrize("md,track,code", [({}, True, 409), (S, False, 404)])
def test_resolve_donnees_manquantes(admin, db, md, track, code):
    cr_id = make_cr(db, md, track)
    r = admin.post(f"/admin/create-requests/{cr_id}/resolve", json={"approve": True, "master_index": 0})
    assert r.status_code == code


def test_resolve_ok_et_rejet_track_supprimee(admin, db):
    cr_id = make_cr(db, S)
    assert admin.post(f"/admin/create-requests/{cr_id}/resolve", json={"approve": True, "master_index": 0}).status_code == 200
    cr2 = make_cr(db, S, track=False)
    assert admin.post(f"/admin/create-requests/{cr2}/resolve", json={"approve": False}).status_code == 200


def test_errors_get_ne_liste_que_les_vrais_depassements_sans_modifier_la_base(admin, db, make_user):
    """Tolérance de 2 s : petit dépassement (corrigé automatiquement ailleurs), durée 0 (inconnue) et
    durée multiple de 100 ne sont plus des conflits ; seul un dépassement de plus de 2 s l'est."""
    u = make_user()
    small = Track(title="petit", duration_ms=192812)
    round_duration = Track(title="rond", duration_ms=180000)
    unknown = Track(title="inconnue", duration_ms=0)
    big = Track(title="gros", duration_ms=1000)
    db.add_all([small, round_duration, unknown, big]); db.commit()
    hist(db, u.id, small.id, 192812 + 2000); hist(db, u.id, round_duration.id, 180500)
    hist(db, u.id, unknown.id, 60000); hist(db, u.id, big.id, 5000); hist(db, u.id, big.id, 100)
    db.commit()
    r = admin.get("/admin/errors")
    assert r.status_code == 200
    body = r.json()
    assert [t["title"] for t in body] == ["gros"]
    assert [h["ms_played"] for h in body[0]["history"]] == [5000]
    db.expire_all()
    assert db.query(TrackHistory).filter(TrackHistory.track_id == small.id).one().ms_played == 194812


def test_errors_pagination_stable_sans_doublon(admin, db, make_user):
    u = make_user()
    ids = []
    for i in range(4):
        t = Track(title=f"t{i}", duration_ms=1000)
        db.add(t); db.commit(); ids.append(t.id)
        hist(db, u.id, t.id, 5000 + i); hist(db, u.id, t.id, 6000 + i)
    db.commit()
    p1 = admin.get("/admin/errors?limit=2&offset=0").json()
    p2 = admin.get("/admin/errors?limit=2&offset=2").json()
    got = [t["id"] for t in p1 + p2]
    assert got == ids and all(len(t["history"]) == 2 for t in p1 + p2)


def test_errors_normalize_ne_corrige_que_les_petits_depassements(admin, db, make_user):
    u = make_user()
    track = Track(title="t", duration_ms=180000)
    unknown = Track(title="inconnue", duration_ms=0)
    db.add_all([track, unknown]); db.commit()
    for ms in (180001, 182000, 182001, 100):
        hist(db, u.id, track.id, ms)
    hist(db, u.id, unknown.id, 60000)
    db.commit()
    r = admin.post("/admin/errors/normalize")
    assert r.status_code == 200 and r.json() == {"history_updated": 2, "tolerance_ms": 2000}
    db.expire_all()
    assert sorted(h.ms_played for h in db.query(TrackHistory).filter(TrackHistory.track_id == track.id)) == [100, 180000, 180000, 182001]
    assert db.query(TrackHistory).filter(TrackHistory.track_id == unknown.id).one().ms_played == 60000


def test_errors_update_track_inconnue_renvoie_404(admin):
    r = admin.post("/admin/errors", json={"id": 999999, "duration_ms": 1000, "title": "x", "history": []})
    assert r.status_code == 404
