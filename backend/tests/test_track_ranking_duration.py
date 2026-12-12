from datetime import datetime

from app.models import MusicProvider, Track, TrackHistory


def test_classements_incluent_un_titre_sans_duree(client, db, make_user, public_cache):
    owner = make_user(session_id="test-tracks")
    track = Track(title="En attente")
    db.add(track)
    db.flush()
    db.add(TrackHistory(user_id=owner.id, track_id=track.id, ms_played=60000,
                        played_at=datetime(2026, 6, 1), provider=MusicProvider.SPOTIFY))
    db.commit()
    client.cookies.set("session_id", "test-tracks")

    for path in ("/data/all/tracks", "/data/my/tracks"):
        response = client.get(path)
        assert response.status_code == 200
        assert response.json()[0]["duration_ms"] is None
