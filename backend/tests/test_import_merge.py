import asyncio

from sqlmodel import select

from app.data_import.workers.MergeWorker import (
    MergeWorker, group_merge_pairs, is_placeholder_image, select_image_artist_pairs,
)
from app.models import Album, Artist, ArtistMapping, MusicProvider, Track, TrackHistory


def test_placeholder():
    assert is_placeholder_image(None) and is_placeholder_image("  ")
    assert is_placeholder_image("https://x/default_artist.png")
    assert not is_placeholder_image("https://i.scdn.co/image/abc")


def test_image_seule_ne_fusionne_pas():
    artists = {1: ("Alpha", "img"), 2: ("Beta", "img")}
    assert select_image_artist_pairs(artists) == []


def test_image_plus_nom_ou_mapping():
    assert select_image_artist_pairs({1: ("Alpha", "img"), 2: (" ALPHA ", "img")}) == [(1, 2)]
    m = {1: {("SPOTIFY", "x")}, 2: {("SPOTIFY", "x")}}
    assert select_image_artist_pairs({1: ("A", "img"), 2: ("B", "img")}, m) == [(1, 2)]


def test_image_placeholder_ou_trop_partagee_ecartee():
    same = {1: ("Alpha", "default.png"), 2: ("Alpha", "default.png")}
    assert select_image_artist_pairs(same) == []
    three = {i: ("Alpha", "img") for i in (1, 2, 3)}
    assert select_image_artist_pairs(three) == []
    assert select_image_artist_pairs({1: ("", ""), 2: ("", "")}) == []


def test_groupes_composantes_connexes():
    assert group_merge_pairs([(1, 2), (2, 3), (5, 6), (3, 1)]) == [(1, [2, 3]), (5, [6])]
    assert group_merge_pairs([(2, 3), (1, 3)]) == [(1, [2, 3])]
    assert group_merge_pairs([]) == []


def test_chaine_de_tracks_sans_orphelin(db, make_user):
    u = make_user()
    ar = Artist(name="A"); db.add(ar); db.commit()
    ts = [Track(title="Same", duration_ms=1000, artist_id=ar.id) for _ in range(3)]
    db.add_all(ts); db.commit()
    from datetime import datetime
    for i, t in enumerate(ts):
        db.add(TrackHistory(played_at=datetime(2026, 1, 1 + i), ms_played=1, provider=MusicProvider.SPOTIFY, user_id=u.id, track_id=t.id))
    db.commit()
    asyncio.run(MergeWorker().find_and_merge_tracks(db))
    db.expire_all()
    left = db.exec(select(Track)).all()
    assert len(left) == 1
    assert {h.track_id for h in db.exec(select(TrackHistory)).all()} == {left[0].id}


def test_artistes_image_commune_distincts_non_fusionnes(db):
    db.add_all([Artist(name="Alpha", image_url="https://x/shared.jpg"), Artist(name="Beta", image_url="https://x/shared.jpg")])
    db.commit()
    asyncio.run(MergeWorker().find_and_merge_artists(db))
    assert len(db.exec(select(Artist)).all()) == 2
