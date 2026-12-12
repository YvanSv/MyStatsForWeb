from datetime import datetime

import pytest

from app.models import MusicProvider, Track, TrackHistory


@pytest.mark.parametrize(("seconds", "minutes"), [(25, 1), (31, 2)])
def test_dashboard_rounds_after_aggregation(client, db, make_user, seconds, minutes):
    user = make_user(slug="alice")
    track = Track(title="Titre", duration_ms=180000)
    db.add(track)
    db.flush()
    for day in (1, 8, 15):
        db.add(TrackHistory(user_id=user.id, track_id=track.id, provider=MusicProvider.SPOTIFY,
                            played_at=datetime(2026, 6, day, 9), ms_played=seconds * 1000))
    db.commit()

    data = client.get("/profile/dashboard/alice").json()
    for key, index in (("clockData", 9), ("weeklyData", 0), ("monthlyData", 5), ("annualData", 0)):
        assert data[key][index]["value"] == minutes
        assert data[key][index]["streams"] == 3

    if seconds == 25:
        short = client.get("/profile/dashboard/alice", params={"end_date": "2026-06-02T00:00:00"}).json()
        assert short["peakHour"] == ["N/A", "9h"]
        assert short["peakDay"] == ["N/A", "Lundi"]
        assert short["peakMonth"] == ["N/A", "Juin"]
