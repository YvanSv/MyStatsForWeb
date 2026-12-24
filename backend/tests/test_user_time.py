from datetime import date, datetime

import pytest
from sqlmodel import select

from app.data.my import resume_shape, weekly
from app.data.my.resume import get_range_dates
from app.models import Album, Artist, MusicProvider, Track, TrackHistory
from app.utils import user_time
from app.utils.user_time import day_bounds_utc, local_date, local_ts, request_timezone, valid_timezone

PARIS = {"X-Timezone": "Europe/Paris"}


@pytest.fixture
def paris():
    token = request_timezone.set("Europe/Paris")
    yield
    request_timezone.reset(token)


@pytest.fixture
def late_play(db, make_user, client):
    """Une écoute le 23/12/2026 à 23:53 UTC, soit le 24/12 à 00:53 à Paris (heure d'hiver)."""
    user = make_user(session_id="tz-owner")
    artist = Artist(name="Vald")
    db.add(artist)
    db.flush()
    album = Album(name="Ce monde est cruel", artist_id=artist.id)
    db.add(album)
    db.flush()
    track = Track(title="Royal Bacon", artist_id=artist.id, album_id=album.id, duration_ms=200000)
    db.add(track)
    db.flush()
    db.add(TrackHistory(user_id=user.id, track_id=track.id, artist_id=artist.id, album_id=album.id,
                        played_at=datetime(2026, 12, 23, 23, 53), provider=MusicProvider.SPOTIFY, ms_played=200000))
    db.commit()
    client.cookies.set("session_id", "tz-owner")
    return user


def test_valid_timezone_refuse_les_noms_inconnus_ou_dangereux():
    assert valid_timezone("Europe/Paris") == "Europe/Paris"
    assert valid_timezone("America/Argentina/Buenos_Aires") == "America/Argentina/Buenos_Aires"
    for bad in (None, "", "Mars/Olympus", "Europe/Paris'; drop table user;--", "x" * 80):
        assert valid_timezone(bad) == "UTC"


def test_bornes_d_un_jour_local_en_utc_y_compris_changement_d_heure(paris):
    assert day_bounds_utc(date(2026, 12, 24), date(2026, 12, 24)) == (datetime(2026, 12, 23, 23), datetime(2026, 12, 24, 23))
    # Été : UTC+2 ; nuit du passage à l'heure d'hiver (25/10/2026) : 25 heures
    assert day_bounds_utc(date(2026, 7, 1), date(2026, 7, 1))[0] == datetime(2026, 6, 30, 22)
    start, end = day_bounds_utc(date(2026, 10, 25), date(2026, 10, 25))
    assert (end - start).total_seconds() == 25 * 3600


def test_sql_heure_et_jour_locaux(db, late_play, paris):
    hour, day = db.exec(select(local_ts(TrackHistory.played_at), local_date(TrackHistory.played_at))).one()
    assert str(hour).startswith("2026-12-24 00:53") and str(day) == "2026-12-24"


def test_sans_fuseau_rien_ne_change(db, late_play):
    assert local_ts(TrackHistory.played_at) is TrackHistory.played_at
    assert str(db.exec(select(local_date(TrackHistory.played_at))).one()) == "2026-12-23"


def test_journal_place_l_ecoute_dans_le_jour_local(client, late_play):
    params = {"month": "2026-12-01", "start": "2026-12-24", "end": "2026-12-24"}
    body = client.get("/data/my/journal", params=params, headers=PARIS).json()
    assert body["calendar"] == {"2026-12-24": 1}
    assert len(body["plays"]) == 1
    assert body["plays"][0]["played_at"].startswith("2026-12-23T23:53")  # instant UTC, affiché localement par le navigateur
    # Sans en-tête : UTC, comme avant
    utc = client.get("/data/my/journal", params={**params, "start": "2026-12-23", "end": "2026-12-23"}).json()
    assert utc["calendar"] == {"2026-12-23": 1} and len(utc["plays"]) == 1


def test_comparaison_par_jours_locaux(client, late_play):
    body = client.get("/data/my/compare", headers=PARIS, params={
        "start_a": "2026-12-23", "end_a": "2026-12-23", "start_b": "2026-12-24", "end_b": "2026-12-24"}).json()
    assert body["a"][0]["plays"] == 0 and body["b"][0]["plays"] == 1


def test_resume_heures_et_jours_locaux(db, late_play, paris):
    hourly = resume_shape.hourly_streams(db, late_play.id, True, None, None)
    assert hourly[0] == 1 and hourly[23] == 0
    weekdays = resume_shape.weekday_streams(db, late_play.id, True, None, None)
    assert weekdays[3] == 1  # jeudi 24/12/2026 (lundi en premier)
    assert resume_shape.daily_activity(db, late_play.id, True, None, None)[0]["date"] == "2026-12-24"


def test_periodes_du_resume_en_jours_locaux(paris):
    start, end = get_range_dates("day", 0, now=datetime(2026, 12, 24, 0, 53))
    assert (start, end) == (datetime(2026, 12, 23, 23), datetime(2026, 12, 24, 23))
    start, end = get_range_dates("year", 0, now=datetime(2026, 7, 1))
    assert (start, end) == (datetime(2025, 12, 31, 23), datetime(2026, 12, 31, 23))


def test_semaine_et_aujourd_hui_dans_le_fuseau(client, db, late_play, monkeypatch):
    monkeypatch.setattr(weekly, "local_today", lambda: date(2026, 12, 24))
    body = client.get("/data/my/weekly", headers=PARIS).json()
    assert body["end_date"] == "2026-12-24"
    assert body["daily"][-1] == {"date": "2026-12-24", "minutes": 3.3}

    from app.data.my import today
    monkeypatch.setattr(today, "local_today", lambda: date(2026, 12, 24))
    assert client.get("/data/my/today", headers=PARIS).json()["nb_streams"] == 1
    assert client.get("/data/my/today").json()["nb_streams"] == 0  # en UTC, l'écoute date du 23


def test_le_fuseau_ne_deborde_pas_d_une_requete_a_l_autre(client, late_play):
    client.get("/data/my/journal", params={"month": "2026-12-01"}, headers=PARIS)
    assert user_time.user_timezone() == "UTC"
    assert client.get("/data/my/journal", params={"month": "2026-12-01"}).json()["calendar"] == {"2026-12-23": 1}


def test_sql_postgresql_utilise_at_time_zone_et_garde_le_group_by_identique(paris):
    from sqlalchemy.dialects import postgresql
    day = local_date(TrackHistory.played_at)
    sql = str(select(day, TrackHistory.id).group_by(day).compile(dialect=postgresql.dialect()))
    expected = "date(timezone('Europe/Paris', timezone('UTC', trackhistory.played_at)))"
    assert sql.count(expected) == 2  # littéral, pas de paramètre lié : SELECT et GROUP BY identiques
