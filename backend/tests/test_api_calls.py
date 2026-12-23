import asyncio
from datetime import datetime, timedelta, timezone

from sqlmodel import select

from app.analytics import api_calls
from app.analytics.api_calls import provider_and_endpoint, record_http_call
from app.data_import.workers.spotify.utils import api_call
from app.models import ApiCallStat, SpotifyQueueStat


def test_provider_et_endpoint_sans_identifiants():
    assert provider_and_endpoint("https://api.spotify.com/v1/tracks/4uLU6hMCjMI75M1A2tKUQC?market=FR") == ("spotify", "/v1/tracks/:id")
    assert provider_and_endpoint("https://api.spotify.com/v1/me/player/currently-playing") == ("spotify", "/v1/me/player/currently-playing")
    assert provider_and_endpoint("https://accounts.spotify.com/api/token") == ("spotify", "/api/token")
    assert provider_and_endpoint("https://musicbrainz.org/ws/2/recording?query=x") == ("musicbrainz", "/ws/2/recording")
    assert provider_and_endpoint("https://coverartarchive.org/release/0b6b4ba0-1e4f-4f0e-8d7e-123456789abc") == ("coverartarchive", "/release/:id")


def test_flush_agrege_par_minute_fournisseur_endpoint_et_utilisateur(db, make_user):
    alice = make_user(session_id="sid-alice")
    token = api_calls.current_session.set("sid-alice")
    record_http_call("https://api.spotify.com/v1/tracks", 200)
    record_http_call("https://api.spotify.com/v1/tracks", 429)
    api_calls.current_session.reset(token)
    record_http_call("https://api.spotify.com/v1/tracks", 500)
    record_http_call("https://musicbrainz.org/ws/2/recording", 503)
    record_http_call("https://musicbrainz.org/ws/2/recording", None)
    api_calls.flush(db)
    api_calls.flush(db)  # rien en attente : aucun doublon
    rows = {(r.provider, r.user_id): (r.calls, r.errors, r.rate_limited) for r in db.exec(select(ApiCallStat)).all()}
    assert rows == {("spotify", alice.id): (2, 0, 1), ("spotify", None): (1, 1, 0), ("musicbrainz", None): (2, 1, 1)}
    record_http_call("https://api.spotify.com/v1/tracks", 200)
    api_calls.flush(db)
    db.expire_all()
    assert sum(r.calls for r in db.exec(select(ApiCallStat).where(ApiCallStat.provider == "spotify")).all()) == 4


def test_session_requests_compte_chaque_reponse():
    class Resp:
        url = "https://api.spotify.com/v1/artists?ids=a,b"
        status_code = 200
    session = api_calls.counted_requests_session()
    for hook in session.hooks["response"]:
        hook(Resp())
    assert [counts for key, counts in api_calls._pending.items() if key[1] == "spotify"] == [[1, 0, 0]]


def test_file_spotify_attente_et_vue_en_direct(db, monkeypatch):
    monkeypatch.setattr(api_call, "_execution_lock", asyncio.Lock())
    monkeypatch.setattr(api_call, "_last_started_at", None)
    monkeypatch.setattr(api_call, "MIN_CALL_INTERVAL", 0)
    seen = []

    async def run():
        release = asyncio.Event()

        async def slow():
            await release.wait()

        async def fast():
            return 1

        first = asyncio.create_task(api_call.run_spotify_task(slow))
        second = asyncio.create_task(api_call.run_spotify_task(fast))
        await asyncio.sleep(0.05)
        seen.extend((e["task"], e["started_at"] is not None) for e in api_calls.queue_snapshot())
        release.set()
        await asyncio.gather(first, second)

    asyncio.run(run())
    assert seen == [("slow", True), ("fast", False)]
    assert api_calls.queue_snapshot() == []
    api_calls.flush(db)
    stats = {s.task: s for s in db.exec(select(SpotifyQueueStat)).all()}
    assert stats["slow"].tasks == 1 and stats["fast"].tasks == 1
    assert stats["fast"].wait_ms >= 40 and stats["fast"].max_wait_ms == stats["fast"].wait_ms
    assert stats["slow"].run_ms >= 40


def test_admin_appels_api_par_minute_et_par_utilisateur(client, db, make_user):
    make_user(isadmin=True, session_id="sid-admin", email="admin@test.fr")
    bob = make_user(email="bob@test.fr", display_name="Bobby")
    now = datetime.now(timezone.utc).replace(tzinfo=None, second=0, microsecond=0)
    db.add_all([
        ApiCallStat(minute=now, provider="spotify", endpoint="/v1/tracks", user_id=bob.id, calls=5, errors=1),
        ApiCallStat(minute=now - timedelta(minutes=2), provider="spotify", endpoint="/v1/me", calls=2, rate_limited=1),
        ApiCallStat(minute=now, provider="musicbrainz", endpoint="/ws/2/recording", calls=3),
        ApiCallStat(minute=now - timedelta(hours=3), provider="spotify", endpoint="/v1/old", calls=99),
        SpotifyQueueStat(minute=now, task="tracks", user_id=bob.id, tasks=2, wait_ms=3000, max_wait_ms=2500, run_ms=400),
        SpotifyQueueStat(minute=now, task="search", tasks=2, wait_ms=1000, max_wait_ms=600, run_ms=200),
    ])
    db.commit()
    client.cookies.set("session_id", "sid-admin")

    data = client.get("/admin/kpi/api-calls?hours=1").json()
    assert data["providers"] == ["spotify", "musicbrainz"]
    assert len(data["series"]) == 60
    last = data["series"][-1]
    assert (last["spotify"], last["musicbrainz"], last["wait_ms"], last["max_wait_ms"]) == (5, 3, 1000, 2500)
    assert data["totals"][0] == {"provider": "spotify", "calls": 7, "errors": 1, "rate_limited": 1, "peak": 5}
    assert data["endpoints"][0]["endpoint"] == "/v1/tracks"
    users = {u["email"]: u for u in data["users"]}
    assert users["bob@test.fr"]["by_provider"] == {"spotify": 5} and users["bob@test.fr"]["avg_wait_ms"] == 1500
    assert users[None]["calls"] == 5 and users[None]["user"] == "system"
    assert data["queue"]["avg_wait_ms"] == 1000 and data["queue"]["by_task"][0]["task"] in ("tracks", "search")
    assert "Bobby" not in str(data)

    only_bob = client.get(f"/admin/kpi/api-calls?hours=1&user={bob.id}").json()
    assert only_bob["providers"] == ["spotify"] and only_bob["series"][-1]["spotify"] == 5
    system = client.get("/admin/kpi/api-calls?hours=1&user=system").json()
    assert system["series"][-1]["musicbrainz"] == 3 and system["series"][-1]["spotify"] == 0


def test_admin_file_en_direct(client, make_user):
    make_user(isadmin=True, session_id="sid-admin", email="admin@test.fr")
    make_user(email="bob@test.fr", session_id="sid-bob")
    token = api_calls.current_session.set("sid-bob")
    running = api_calls.queue_enter("spotify", "tracks")
    api_calls.queue_start(running)
    api_calls.queue_enter("spotify", "search")
    api_calls.current_session.reset(token)
    api_calls.queue_enter("musicbrainz", "get_recording_by_search")
    client.cookies.set("session_id", "sid-admin")

    queues = {q["queue"]: q for q in client.get("/admin/kpi/api-queue").json()["queues"]}
    assert queues["spotify"]["running"]["task"] == "tracks" and queues["spotify"]["running"]["email"] == "bob@test.fr"
    assert queues["spotify"]["waiting_count"] == 1 and queues["spotify"]["waiting"][0]["task"] == "search"
    assert queues["musicbrainz"]["running"] is None and queues["musicbrainz"]["waiting"][0]["email"] is None


def test_endpoints_reserves_aux_admins(client, make_user):
    make_user(session_id="sid-u")
    client.cookies.set("session_id", "sid-u")
    assert client.get("/admin/kpi/api-calls").status_code == 403
    assert client.get("/admin/kpi/api-queue").status_code == 403
