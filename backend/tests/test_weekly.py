from datetime import date, datetime

from app.data.my import weekly
from app.models import Artist, MusicProvider, Track, TrackHistory


def test_weekly_overview(client, db, make_user, monkeypatch):
    today = date(2026, 12, 12)
    get_stats = weekly.get_weekly_stats
    monkeypatch.setattr(weekly, "get_weekly_stats", lambda db, user_id, _: get_stats(db, user_id, today))

    user = make_user(session_id="weekly-user")
    other_user = make_user(session_id="weekly-other")
    rising, discovered, older = Artist(name="En hausse", image_url="hausse.jpg"), Artist(name="Découverte"), Artist(name="Déjà connu")
    db.add_all([rising, discovered, older])
    db.flush()
    track = Track(title="Titre", artist_id=rising.id)
    db.add(track)
    db.flush()

    def play(owner, when, artist_id):
        db.add(TrackHistory(user_id=owner.id, track_id=track.id, artist_id=artist_id,
                            played_at=when, ms_played=60000, provider=MusicProvider.SPOTIFY))

    play(user, datetime(2026, 11, 29), rising.id)  # début des sept jours précédents
    play(user, datetime(2026, 12, 6), None)       # artiste connu via le titre
    play(user, datetime(2026, 12, 12, 23), rising.id)
    play(user, datetime(2026, 12, 10), discovered.id)
    play(user, datetime(2026, 12, 9), discovered.id)
    play(user, datetime(2026, 11, 28, 23), older.id)
    play(user, datetime(2026, 12, 10), older.id)
    play(user, datetime(2026, 12, 13), rising.id)   # borne de fin exclue
    play(other_user, datetime(2026, 11, 30), discovered.id)
    db.commit()

    assert client.get("/data/my/weekly").status_code == 401
    client.cookies.set("session_id", "weekly-user")
    response = client.get("/data/my/weekly")
    assert response.status_code == 200
    assert response.json() == {
        "start_date": "2026-12-06",
        "end_date": "2026-12-12",
        "minutes": 5,
        "previous_minutes": 1,
        "rising_artist": {"id": rising.id, "name": "En hausse", "extra_streams": 1, "image": "hausse.jpg"},
        "discoveries": [{"id": discovered.id, "name": "Découverte", "image": None}],
        "daily": [
            {"date": "2026-12-06", "minutes": 1},
            {"date": "2026-12-07", "minutes": 0},
            {"date": "2026-12-08", "minutes": 0},
            {"date": "2026-12-09", "minutes": 1},
            {"date": "2026-12-10", "minutes": 2},
            {"date": "2026-12-11", "minutes": 0},
            {"date": "2026-12-12", "minutes": 1},
        ],
    }


def test_weekly_empty_history(client, make_user):
    make_user(session_id="weekly-empty")
    client.cookies.set("session_id", "weekly-empty")
    response = client.get("/data/my/weekly")
    assert response.status_code == 200
    data = response.json()
    assert data["minutes"] == data["previous_minutes"] == 0
    assert data["rising_artist"] is None
    assert data["discoveries"] == []
    assert len(data["daily"]) == 7 and all(day["minutes"] == 0 for day in data["daily"])
