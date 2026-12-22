from datetime import datetime

from app.data.my.resume_shape import shift_year
from tests.test_resume import get_resume, setup  # noqa: F401 (fixture réutilisée)


def test_shift_year():
    assert shift_year(datetime(2026, 3, 1)) == datetime(2025, 3, 1)
    assert shift_year(datetime(2024, 2, 29, 12)) == datetime(2023, 2, 28, 12)
    assert shift_year(None) is None
    assert shift_year(datetime(1, 6, 1)) is None


def test_graphiques_heures_jours_et_courbe(client, setup):
    y, listen, t1, t2 = setup["year"], setup["listen"], setup["t1"], setup["t2"]
    # Lundi 5 janvier 2026 si y = 2026 : on lit le jour attendu via weekday() pour rester valable chaque année
    monday = datetime(y, 1, 5, 9)
    listen(t1, monday, 180000)
    listen(t1, monday.replace(hour=21), 90000)
    listen(t2, datetime(y, 1, 6, 9), 60000)
    j = get_resume(client, range="year").json()
    assert sum(j["hourly"]) == 3 and j["hourly"][9] == 2 and j["hourly"][21] == 1
    assert len(j["weekdays"]) == 7 and sum(j["weekdays"]) == 3
    assert j["weekdays"][monday.weekday()] == 2
    assert j["daily"] == [
        {"date": f"{y}-01-05", "streams": 2, "minutes": 4},
        {"date": f"{y}-01-06", "streams": 1, "minutes": 1},
    ]
    # (180 + 90 + 60) s écoutées sur 3 x 180 s
    assert j["engagement"] == round(100 * 330 / 540, 1)


def test_galeries_et_souvenirs(client, setup):
    y, listen, t1, t2 = setup["year"], setup["listen"], setup["t1"], setup["t2"]
    setup["t1"].album.image_url = "b1.jpg"
    listen(t2, datetime(y, 1, 1, 8))
    for minute in range(3): listen(t1, datetime(y, 1, 2, 10, minute))  # 3 fois d'affilée
    listen(t2, datetime(y, 1, 2, 11))
    listen(t2, datetime(y - 1, 1, 3, 10))  # un an plus tôt
    j = get_resume(client, range="year").json()
    assert [a["name"] for a in j["gallery_albums"]] == ["B1"]  # seuls les albums avec une image
    assert j["first_play"]["name"] == "T2" and j["first_play"]["artist"] == "A2"
    assert j["longest_repeat"] == {"name": "T1", "artist": "A1", "image": "b1.jpg", "played_at": None, "count": 3}
    assert j["year_ago_top"]["name"] == "T2" and j["year_ago_top"]["streams"] == 1


def test_sans_ecoute_repetee_ni_annee_precedente(client, setup):
    y, listen = setup["year"], setup["listen"]
    listen(setup["t1"], datetime(y, 1, 1, 8))
    listen(setup["t2"], datetime(y, 1, 1, 9))
    j = get_resume(client, range="year").json()
    assert j["longest_repeat"] is None
    assert j["year_ago_top"] is None
    assert get_resume(client, range="lifetime").json()["year_ago_top"] is None
