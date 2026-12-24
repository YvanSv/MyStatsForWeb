from datetime import datetime

from app.models import Album, Artist, MusicProvider, Track, TrackHistory


def test_covers_most_played_first_deduplicated_and_private(client, db, make_user):
    me = make_user(session_id="covers-owner")
    other = make_user(session_id="covers-other")
    big, small, faceless = Artist(name="Big", image_url="big.jpg"), Artist(name="Small", image_url="small.jpg"), Artist(name="Sans photo")
    db.add_all([big, small, faceless])
    db.flush()
    first, second = Album(name="Un", artist_id=big.id, image_url="un.jpg"), Album(name="Deux", artist_id=small.id, image_url="deux.jpg")
    db.add_all([first, second])
    db.flush()
    tracks = [Track(title="A", artist_id=big.id, album_id=first.id), Track(title="B", artist_id=big.id, album_id=first.id),
              Track(title="C", artist_id=small.id, album_id=second.id), Track(title="D", artist_id=faceless.id)]
    db.add_all(tracks)
    db.flush()
    for track, count, owner in [(tracks[0], 5, me), (tracks[1], 4, me), (tracks[2], 2, me), (tracks[3], 9, me), (tracks[2], 50, other)]:
        for i in range(count):
            db.add(TrackHistory(user_id=owner.id, track_id=track.id, artist_id=track.artist_id, album_id=track.album_id,
                                played_at=datetime(2026, 1, 1, 0, i), provider=MusicProvider.SPOTIFY, ms_played=1000))
    db.commit()
    client.cookies.set("session_id", "covers-owner")
    # Pochettes sans doublon (A et B partagent l'album), éléments sans image ignorés, écoutes des autres non comptées
    assert client.get("/data/my/covers").json() == {"tracks": ["un.jpg", "deux.jpg"], "albums": ["un.jpg", "deux.jpg"], "artists": ["big.jpg", "small.jpg"]}
    # 12 pochettes différentes même quand le top est dominé par un seul album
    many = [Album(name=f"Album {i}", artist_id=big.id, image_url=f"album{i}.jpg") for i in range(14)]
    db.add_all(many)
    db.flush()
    filler = [Track(title=f"Titre {i}", artist_id=big.id, album_id=first.id) for i in range(70)]
    singles = [Track(title=f"Single {i}", artist_id=big.id, album_id=album.id) for i, album in enumerate(many)]
    db.add_all(filler + singles)
    db.flush()
    for track in filler:
        for i in range(3):
            db.add(TrackHistory(user_id=me.id, track_id=track.id, played_at=datetime(2026, 2, 1, 0, i), provider=MusicProvider.SPOTIFY, ms_played=1000))
    for track in singles:
        db.add(TrackHistory(user_id=me.id, track_id=track.id, played_at=datetime(2026, 2, 2), provider=MusicProvider.SPOTIFY, ms_played=1000))
    db.commit()
    images = client.get("/data/my/covers").json()["tracks"]
    assert len(images) == 12 and len(set(images)) == 12 and images[0] == "un.jpg"
    client.cookies.clear()
    assert client.get("/data/my/covers").status_code == 401
