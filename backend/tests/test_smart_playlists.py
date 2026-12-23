from datetime import date, datetime

import pytest
import spotipy

from app.data.my import smart_playlists, spotify_availability
from app.data.my.explore import months_before
from app.models import Album, Artist, MusicProvider, Track, TrackHistory, TrackMapping


class FrozenDatetime(datetime):
    @classmethod
    def now(cls, tz=None):
        return cls(2026, 12, 12, tzinfo=tz)


@pytest.fixture
def library(db, make_user, client, monkeypatch):
    """
    Aujourd'hui : 12/12/2026. Bornes : rediscover < 12/06/2026, discoveries >= 12/09/2026,
    timeless avec une écoute >= 12/12/2025.
    """
    monkeypatch.setattr(smart_playlists, "datetime", FrozenDatetime)
    user = make_user(session_id="owner")
    other = make_user(session_id="other")
    artist = Artist(name="Bekar")
    db.add(artist)
    db.flush()
    album = Album(name="Album", artist_id=artist.id, image_url="https://img/cover.jpg")
    db.add(album)
    db.flush()
    names = ("favori", "moyen", "recent", "sans_spotify", "autre_compte", "nouveau", "nouveau_rare",
             "classique", "classique_moins_long", "presque_classique", "ancien_classique",
             "decembre", "decembre_unique", "decembre_et_janvier")
    tracks = {name: Track(title=name, artist_id=artist.id, album_id=album.id, duration_ms=180000) for name in names}
    db.add_all(tracks.values())
    db.flush()
    for name, track in tracks.items():
        if name != "sans_spotify":
            db.add(TrackMapping(provider=MusicProvider.SPOTIFY, provider_id=f"sp_{name}", track_id=track.id))

    def play(name, *moments, owner=user, count=1):
        for moment in moments:
            for _ in range(count):
                db.add(TrackHistory(user_id=owner.id, track_id=tracks[name].id, artist_id=artist.id,
                                    album_id=album.id, played_at=datetime.fromisoformat(moment),
                                    provider=MusicProvider.SPOTIFY, ms_played=180000))

    play("favori", "2025-11-01T10:00:00", count=6)
    play("moyen", "2026-06-11T23:59:59", count=2)
    play("recent", "2025-01-01T10:00:00", count=9)
    play("recent", "2026-06-12T00:00:00")
    play("sans_spotify", "2025-01-01T10:00:00", count=9)
    play("autre_compte", "2026-10-01T10:00:00", owner=other, count=9)
    play("nouveau", "2026-09-12T00:00:00", "2026-10-01T10:00:00", "2026-11-01T10:00:00", "2026-12-01T10:00:00")
    play("nouveau_rare", "2026-11-01T10:00:00", "2026-11-02T10:00:00")
    # 13 mois (11/2025 -> 11/2026), 12 mois (07/2025 -> 06/2026, écoutés deux fois), 11 mois seulement
    play("classique", "2025-11-15T10:00:00", "2025-12-15T10:00:00", *[f"2026-{month:02d}-15T10:00:00" for month in range(1, 12)])
    play("classique_moins_long", *[f"2025-{month:02d}-15T10:00:00" for month in range(7, 13)],
         *[f"2026-{month:02d}-15T10:00:00" for month in range(1, 7)], count=2)
    play("presque_classique", *[f"2026-{month:02d}-15T10:00:00" for month in range(1, 12)])
    # Décembre 2025 : seules les écoutes de ce mois comptent pour year_ago
    play("decembre", "2025-12-01T00:00:00", "2025-12-20T10:00:00", "2025-12-31T23:59:59")
    play("decembre_unique", "2025-12-10T10:00:00")
    play("decembre_et_janvier", "2025-12-05T10:00:00", "2025-12-06T10:00:00", "2025-11-30T23:59:59")
    play("decembre_et_janvier", "2026-01-01T00:00:00", count=20)
    play("ancien_classique", *[f"2024-{month:02d}-15T10:00:00" for month in range(1, 9)])
    db.commit()
    client.cookies.set("session_id", "owner")
    return tracks


def ids(response, library):
    by_id = {track.id: name for name, track in library.items()}
    return [by_id[row["id"]] for row in response.json()["tracks"]]


def test_months_before_ramene_au_dernier_jour_du_mois():
    assert months_before(date(2026, 8, 31), 6) == date(2026, 2, 28)
    assert months_before(date(2026, 3, 15), 6) == date(2025, 9, 15)


def test_a_redecouvrir_titres_sans_ecoute_depuis_six_mois_classes_par_rating(client, library):
    response = client.get("/data/my/playlists/rediscover")
    assert response.status_code == 200, response.text
    body = response.json()
    assert (body["kind"], body["size"], body["cutoff"]) == ("rediscover", 30, "2026-06-12")
    assert set(ids(response, library)) == {"favori", "moyen", "ancien_classique", "decembre", "decembre_unique",
                                           "decembre_et_janvier"}
    ratings = [row["rating"] for row in body["tracks"]]
    assert ratings == sorted(ratings, reverse=True)
    favori = next(row for row in body["tracks"] if row["id"] == library["favori"].id)
    assert favori | {"rating": None} == {"id": library["favori"].id, "name": "favori", "artist": "Bekar",
                                          "cover": "https://img/cover.jpg", "plays": 6, "months": 1, "rating": None,
                                          "last_date": "2025-11-01"}


def test_decouvertes_titres_decouverts_depuis_trois_mois_et_ecoutes_trois_fois(client, library):
    response = client.get("/data/my/playlists/discoveries")
    assert response.status_code == 200, response.text
    assert response.json()["cutoff"] == "2026-09-12"
    assert ids(response, library) == ["nouveau"]


def test_indemodables_classes_par_nombre_de_mois_differents(client, library):
    response = client.get("/data/my/playlists/timeless")
    assert response.status_code == 200, response.text
    assert response.json()["cutoff"] == "2025-12-12"
    assert ids(response, library) == ["classique", "classique_moins_long"]
    assert [row["months"] for row in response.json()["tracks"]] == [13, 12]


def test_il_y_a_un_an_ce_mois_ci_ne_compte_que_les_ecoutes_du_mois(client, library):
    response = client.get("/data/my/playlists/year_ago")
    assert response.status_code == 200, response.text
    assert response.json()["cutoff"] == "2025-12-01"
    # classique_moins_long est aussi écouté deux fois en décembre 2025 ; à rating égal, ordre par id
    assert ids(response, library) == ["decembre", "classique_moins_long", "decembre_et_janvier"]
    assert [row["plays"] for row in response.json()["tracks"]] == [3, 2, 2]


def test_type_de_playlist_inconnu_et_session_obligatoire(client, library):
    assert client.get("/data/my/playlists/autre").status_code == 422
    client.cookies.clear()
    assert client.get("/data/my/playlists/rediscover").status_code == 401


class FakeSpotify:
    def __init__(self):
        self.error = None
        self.calls = []

    def current_user_playlist_create(self, name, public=True, description=""):
        if self.error:
            raise self.error
        self.calls.append(("create", name, public, description))
        return {"id": "pl1", "external_urls": {"spotify": "https://open.spotify.com/playlist/pl1"}}

    def playlist_add_items(self, playlist_id, items):
        self.calls.append(("add", playlist_id, items))


@pytest.fixture
def spotify(monkeypatch):
    fake = FakeSpotify()

    async def fake_token(user, db):
        return "token"

    async def fake_task(func, *args, **kwargs):
        return func(*args, **kwargs)

    monkeypatch.setattr(smart_playlists, "get_valid_access_token", fake_token)
    monkeypatch.setattr(smart_playlists, "get_spotify_users_client", lambda token: fake)
    monkeypatch.setattr(smart_playlists, "run_spotify_task", fake_task)
    return fake


def test_creation_garde_l_ordre_et_ignore_les_titres_inutilisables(client, library, spotify):
    track_ids = [library[name].id for name in ("moyen", "sans_spotify", "autre_compte", "favori", "moyen")]
    response = client.post("/data/my/playlists", json={"name": " À redécouvrir ", "track_ids": track_ids})
    assert response.status_code == 200, response.text
    assert response.json() == {"url": "https://open.spotify.com/playlist/pl1", "added": 2}
    assert spotify.calls == [("create", "À redécouvrir", False, ""),
                             ("add", "pl1", ["spotify:track:sp_moyen", "spotify:track:sp_favori"])]


def test_creation_sans_titre_spotify_refusee(client, library, spotify):
    response = client.post("/data/my/playlists", json={"name": "x", "track_ids": [library["sans_spotify"].id]})
    assert response.status_code == 400
    assert spotify.calls == []


@pytest.mark.parametrize(("status", "expected"), [(403, 409), (429, 429), (500, 502)])
def test_erreurs_spotify_traduites(client, library, spotify, status, expected):
    spotify.error = spotipy.exceptions.SpotifyException(status, -1, "Insufficient client scope")
    response = client.post("/data/my/playlists", json={"name": "x", "track_ids": [library["favori"].id]})
    assert response.status_code == expected
    assert isinstance(response.json()["detail"], str)


def test_pepites_titres_reecoutes_jusqu_au_bout_des_artistes_preferes(client, db, make_user, monkeypatch):
    """
    GEMS_ARTISTS ramené à 3 : A, C et B sont retenus, D (moins bien noté) est écarté.
    Chez A, hors top 5 : a_zappe (33 % écouté), a_une_fois (1 écoute) et a_trop (9 écoutes) sont exclus ;
    4 titres restent, seuls les 3 meilleurs sont gardés (a_p2, écouté à 94 %, est le 4e).
    """
    monkeypatch.setattr(smart_playlists, "GEMS_ARTISTS", 3)
    user = make_user(session_id="gems")
    full = 180000
    plays_by_artist = {
        "C": {"c_tube1": (40, full), "c_tube2": (40, full)},
        "A": {**{f"a_tube{i}": (15, full) for i in range(5)}, "a_zappe": (4, 60000), "a_une_fois": (1, full),
              "a_trop": (9, full), "a_p1": (3, full), "a_p2": (2, 170000), "a_p3": (5, full), "a_p4": (2, full)},
        "B": {**{f"b_tube{i}": (9, full) for i in range(5)}, "b_p": (2, 175000), "b_sans_spotify": (3, full)},
        "D": {f"d_titre{i}": (2, full) for i in range(7)},
    }
    names = {}
    for artist_name, tracks in plays_by_artist.items():
        artist = Artist(name=artist_name)
        db.add(artist)
        db.flush()
        for title, (count, ms) in tracks.items():
            track = Track(title=title, artist_id=artist.id, duration_ms=full)
            db.add(track)
            db.flush()
            names[track.id] = title
            if title != "b_sans_spotify":
                db.add(TrackMapping(provider=MusicProvider.SPOTIFY, provider_id=f"sp_{title}", track_id=track.id))
            for n in range(count):
                db.add(TrackHistory(user_id=user.id, track_id=track.id, artist_id=artist.id, provider=MusicProvider.SPOTIFY,
                                    played_at=datetime(2026, 1, 1 + n % 28, 10), ms_played=ms))
    db.commit()
    client.cookies.set("session_id", "gems")

    response = client.get("/data/my/playlists/gems")
    assert response.status_code == 200, response.text
    assert response.json()["cutoff"] is None
    assert [names[row["id"]] for row in response.json()["tracks"]] == ["a_p3", "a_p1", "a_p4", "b_p"]


def _add_version(db, library, title, played_at, spotify_id, count=1):
    """Autre version d'un morceau (réédition, autre ISRC) : un autre titre en base, même nom et même artiste."""
    base = library["favori"]
    track = Track(title=title, artist_id=base.artist_id, album_id=base.album_id, duration_ms=180000)
    db.add(track)
    db.flush()
    db.add(TrackMapping(provider=MusicProvider.SPOTIFY, provider_id=spotify_id, track_id=track.id))
    owner = db.exec(TrackHistory.__table__.select().where(TrackHistory.track_id == base.id)).first().user_id
    for _ in range(count):
        db.add(TrackHistory(user_id=owner, track_id=track.id, artist_id=base.artist_id, album_id=base.album_id,
                            played_at=datetime.fromisoformat(played_at), provider=MusicProvider.SPOTIFY, ms_played=180000))
    db.commit()
    return track


def test_a_redecouvrir_ecarte_un_morceau_reecoute_recemment_sous_une_autre_version(client, db, library):
    # « Favori » réédité (autre ISRC) : la nouvelle version a été écoutée le mois dernier
    _add_version(db, library, "  FAVORI ", "2026-11-20T10:00:00", "sp_favori_reedition")
    names = {row["name"] for row in client.get("/data/my/playlists/rediscover").json()["tracks"]}
    assert "favori" not in names
    assert "moyen" in names


def test_un_seul_exemplaire_d_un_morceau_present_en_plusieurs_versions(client, db, library):
    # Les deux versions de « Favori » sont anciennes : une seule est proposée, la mieux classée
    _add_version(db, library, "Favori", "2025-10-01T10:00:00", "sp_favori_v2")
    response = client.get("/data/my/playlists/rediscover")
    tracks = response.json()["tracks"]
    assert [row["name"].lower() for row in tracks].count("favori") == 1
    assert next(row for row in tracks if row["name"].lower() == "favori")["id"] == library["favori"].id


class FakeCatalog:
    """Réponses de Spotify pour « plusieurs titres » : None = titre retiré, is_playable=False = illisible."""
    def __init__(self, removed=(), blocked=()):
        self.removed, self.blocked, self.calls = set(removed), set(blocked), []

    def tracks(self, ids, market=None):
        self.calls.append((list(ids), market))
        return {"tracks": [None if i in self.removed else {"id": i, "is_playable": i not in self.blocked} for i in ids]}


@pytest.fixture
def catalog(monkeypatch):
    fake = FakeCatalog(removed={"sp_favori"}, blocked={"sp_moyen"})

    async def fake_token(user, db):
        return "token"

    async def fake_task(func, *args, **kwargs):
        return func(*args, **kwargs)

    monkeypatch.setattr(spotify_availability, "get_valid_access_token", fake_token)
    monkeypatch.setattr(spotify_availability, "get_spotify_users_client", lambda token: fake)
    monkeypatch.setattr(spotify_availability, "run_spotify_task", fake_task)
    return fake


def test_les_titres_que_spotify_ne_peut_plus_lire_sont_retires(client, library, catalog):
    response = client.get("/data/my/playlists/rediscover")
    assert response.status_code == 200, response.text
    names = set(ids(response, library))
    assert "favori" not in names and "moyen" not in names
    assert {"ancien_classique", "decembre"} <= names
    # Une vérification pour le pays du compte, par lots
    assert all(market == "from_token" and len(chunk) <= 50 for chunk, market in catalog.calls)


def test_sans_reponse_de_spotify_l_apercu_reste_disponible(client, library, monkeypatch):
    async def broken_token(user, db):
        raise RuntimeError("Spotify indisponible")

    monkeypatch.setattr(spotify_availability, "get_valid_access_token", broken_token)
    response = client.get("/data/my/playlists/rediscover")
    assert response.status_code == 200
    assert "favori" in ids(response, library)


def test_la_disponibilite_est_gardee_et_n_est_pas_redemandee(client, library, catalog):
    client.get("/data/my/playlists/rediscover")
    asked = len(catalog.calls)
    assert asked > 0
    response = client.get("/data/my/playlists/rediscover")
    assert len(catalog.calls) == asked  # rien de nouveau à demander à Spotify
    assert "favori" not in ids(response, library)  # le titre retiré reste écarté


def test_une_file_spotify_trop_lente_ne_bloque_pas_l_apercu(client, library, catalog, monkeypatch):
    import asyncio

    async def stuck_task(func, *args, **kwargs):
        await asyncio.sleep(60)

    monkeypatch.setattr(spotify_availability, "run_spotify_task", stuck_task)
    monkeypatch.setattr(spotify_availability, "AVAILABILITY_TIMEOUT", 0.05)
    response = client.get("/data/my/playlists/rediscover")
    assert response.status_code == 200
    assert "favori" in ids(response, library)  # non vérifié : gardé
