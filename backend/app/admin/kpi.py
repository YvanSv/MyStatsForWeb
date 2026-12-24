"""
KPI clients pour le dashboard admin, calculés à partir des UsageEvent.

Anonymisé : aucun nom, slug, avatar ni donnée d'écoute ; un utilisateur n'est identifié que par son email.
Les visiteurs non connectés ne sont que comptés (identifiant aléatoire du navigateur, jamais renvoyé).
"""
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Query
from sqlalchemy import distinct, func
from sqlmodel import Session, select

from app.database import get_session
from app.analytics import api_calls
from app.utils.user_time import day_start_utc, local_date, local_today
from app.models import ApiCallStat, ImportBatch, MusicProvider, SpotifyQueueStat, UsageEvent, User, UserAccount

router = APIRouter(prefix="/kpi")

TOP_PAGES = 15
MAX_USERS = 500


def _now():
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _day(value) -> str:
    """func.date renvoie une chaîne en SQLite et une date en PostgreSQL."""
    return value.isoformat() if isinstance(value, (date, datetime)) else str(value)[:10]


def _active(db: Session, since: datetime) -> int:
    return db.exec(select(func.count(distinct(UsageEvent.user_id)))
                   .where(UsageEvent.created_at >= since, UsageEvent.user_id.is_not(None))).one()


def _users_with(db: Session, name: str, since: datetime | None = None) -> set[int]:
    query = select(distinct(UsageEvent.user_id)).where(UsageEvent.name == name, UsageEvent.user_id.is_not(None))
    if since:
        query = query.where(UsageEvent.created_at >= since)
    return set(db.exec(query).all())


@router.get("")
def kpi(days: int = Query(30, ge=1, le=365), db: Session = Depends(get_session)):
    now = _now()
    first_day = local_today() - timedelta(days=days - 1)
    since = day_start_utc(first_day)  # jours locaux de l'admin
    in_period = UsageEvent.created_at >= since

    all_users = set(db.exec(select(User.id)).all())
    spotify_users = set(db.exec(select(distinct(UserAccount.user_id))
                                .where(func.upper(UserAccount.provider) == MusicProvider.SPOTIFY.value)).all())
    importers = set(db.exec(select(distinct(ImportBatch.user_id)).where(ImportBatch.undone_at.is_(None))).all())
    playlist_users = _users_with(db, "playlist_create")
    active_7 = set(db.exec(select(distinct(UsageEvent.user_id))
                           .where(UsageEvent.created_at >= now - timedelta(days=7),
                                  UsageEvent.user_id.is_not(None))).all())

    totals = {
        "users": len(all_users),
        "signups": len(_users_with(db, "signup", since)),
        "spotify_linked": len(spotify_users & all_users),
        "importers": len(importers & all_users),
        "playlist_creators": len(playlist_users & all_users),
        "active_users": _active(db, since),
        "visitors": db.exec(select(func.count(distinct(UsageEvent.visitor_id)))
                            .where(in_period, UsageEvent.user_id.is_(None), UsageEvent.visitor_id.is_not(None))).one(),
        "page_views": db.exec(select(func.count()).where(in_period, UsageEvent.name == "page_view")).one(),
    }
    activity = {
        "dau": _active(db, now - timedelta(days=1)),
        "wau": len(active_7),
        "mau": _active(db, now - timedelta(days=30)),
    }

    # Série quotidienne : jours sans événement compris, pour un axe continu
    day = local_date(UsageEvent.created_at)
    series = {(first_day + timedelta(days=i)).isoformat(): {"active_users": 0, "visitors": 0, "page_views": 0,
                                                              "signups": 0}
              for i in range(days)}
    rows = db.exec(select(day, func.count(distinct(UsageEvent.user_id)),
                          func.count(distinct(UsageEvent.visitor_id)).filter(UsageEvent.user_id.is_(None)))
                   .where(in_period).group_by(day)).all()
    for value, users, visitors in rows:
        if (key := _day(value)) in series:
            series[key].update(active_users=users, visitors=visitors)
    rows = db.exec(select(day, UsageEvent.name, func.count()).where(in_period, UsageEvent.name.in_(
        ["page_view", "signup"])).group_by(day, UsageEvent.name)).all()
    for value, name, count in rows:
        if (key := _day(value)) in series:
            series[key]["page_views" if name == "page_view" else "signups"] = count
    daily = [{"date": key, **values} for key, values in series.items()]

    features = [{"name": name, "count": count, "users": users}
                for name, count, users in db.exec(
                    select(UsageEvent.name, func.count(), func.count(distinct(UsageEvent.user_id)))
                    .where(in_period, UsageEvent.name != "page_view")
                    .group_by(UsageEvent.name).order_by(func.count().desc())).all()]

    views = func.count()
    pages = [{"path": path, "views": count, "users": users}
             for path, count, users in db.exec(
                 select(UsageEvent.path, views, func.count(distinct(UsageEvent.user_id)))
                 .where(in_period, UsageEvent.name == "page_view", UsageEvent.path.is_not(None))
                 .group_by(UsageEvent.path).order_by(views.desc()).limit(TOP_PAGES)).all()]

    funnel = [
        {"step": "users", "users": len(all_users)},
        {"step": "spotify_linked", "users": len(spotify_users & all_users)},
        {"step": "imported", "users": len(importers & all_users)},
        {"step": "playlist_created", "users": len(playlist_users & all_users)},
        {"step": "active_7d", "users": len(active_7 & all_users)},
    ]

    # Par utilisateur : email seulement, aucune autre donnée personnelle
    stats = {user_id: (first, last, events, page_views) for user_id, first, last, events, page_views in db.exec(
        select(UsageEvent.user_id, func.min(UsageEvent.created_at), func.max(UsageEvent.created_at), func.count(),
               func.count().filter(UsageEvent.name == "page_view"))
        .where(UsageEvent.user_id.is_not(None)).group_by(UsageEvent.user_id)).all()}
    import_counts = dict(db.exec(select(ImportBatch.user_id, func.count())
                                 .where(ImportBatch.undone_at.is_(None)).group_by(ImportBatch.user_id)).all())
    users = []
    for user_id, email in db.exec(select(User.id, User.email)).all():
        first, last, events, page_views = stats.get(user_id, (None, None, 0, 0))
        users.append({"email": email, "first_seen": first, "last_seen": last, "events": events,
                      "page_views": page_views, "spotify": user_id in spotify_users,
                      "imports": import_counts.get(user_id, 0)})
    users.sort(key=lambda u: u["last_seen"] or datetime.min, reverse=True)

    return {"days": days, "since": since, "totals": totals, "activity": activity, "daily": daily,
            "features": features, "pages": pages, "funnel": funnel, "users": users[:MAX_USERS]}


# --- Appels aux API externes ---

PROVIDER_ORDER = ["spotify", "musicbrainz", "coverartarchive", "soundcharts"]
QUEUES = ["spotify", "musicbrainz"]
TOP_ENDPOINTS = 20
SYSTEM = "system"


def _ordered(providers) -> list[str]:
    return sorted(set(providers), key=lambda p: (PROVIDER_ORDER.index(p) if p in PROVIDER_ORDER else len(PROVIDER_ORDER), p))


def _user_filter(model, user: str | None):
    """`user` : id d'un utilisateur, « system » pour les appels sans utilisateur, rien pour tout le monde."""
    if not user:
        return []
    if user == SYSTEM:
        return [model.user_id.is_(None)]
    return [model.user_id == int(user)] if user.isdigit() else [model.user_id == -1]


@router.get("/api-calls")
def api_calls_stats(hours: int = Query(1, ge=1, le=24), user: str | None = Query(None, max_length=12),
                    db: Session = Depends(get_session)):
    """Appels par minute et par fournisseur, détail par endpoint et par utilisateur (email), attente de la file Spotify."""
    api_calls.flush(db)  # les compteurs de la minute en cours aussi
    now = _now().replace(second=0, microsecond=0)
    since = now - timedelta(minutes=hours * 60 - 1)
    calls_where = [ApiCallStat.minute >= since, *_user_filter(ApiCallStat, user)]
    queue_where = [SpotifyQueueStat.minute >= since, *_user_filter(SpotifyQueueStat, user)]

    per_minute = db.exec(select(ApiCallStat.minute, ApiCallStat.provider, func.sum(ApiCallStat.calls))
                         .where(*calls_where).group_by(ApiCallStat.minute, ApiCallStat.provider)).all()
    providers = _ordered(p for _, p, _ in per_minute)
    minutes = [since + timedelta(minutes=i) for i in range(hours * 60)]
    series = {m: {"minute": m, **{p: 0 for p in providers}, "wait_ms": None, "max_wait_ms": None} for m in minutes}
    peaks: dict[str, int] = {}
    for minute, provider, calls in per_minute:
        if minute in series:
            series[minute][provider] = int(calls)
        peaks[provider] = max(peaks.get(provider, 0), int(calls))

    for minute, tasks, wait, longest in db.exec(
            select(SpotifyQueueStat.minute, func.sum(SpotifyQueueStat.tasks), func.sum(SpotifyQueueStat.wait_ms),
                   func.max(SpotifyQueueStat.max_wait_ms)).where(*queue_where).group_by(SpotifyQueueStat.minute)).all():
        if minute in series and tasks:
            series[minute].update(wait_ms=round(wait / tasks), max_wait_ms=int(longest))

    totals = [{"provider": p, "calls": int(c), "errors": int(e), "rate_limited": int(r), "peak": peaks.get(p, 0)}
              for p, c, e, r in db.exec(select(ApiCallStat.provider, func.sum(ApiCallStat.calls), func.sum(ApiCallStat.errors),
                                               func.sum(ApiCallStat.rate_limited)).where(*calls_where)
                                        .group_by(ApiCallStat.provider)).all()]
    totals.sort(key=lambda t: providers.index(t["provider"]))

    calls_sum = func.sum(ApiCallStat.calls)
    endpoints = [{"provider": p, "endpoint": ep, "calls": int(c), "errors": int(e), "rate_limited": int(r)}
                 for p, ep, c, e, r in db.exec(
                     select(ApiCallStat.provider, ApiCallStat.endpoint, calls_sum, func.sum(ApiCallStat.errors),
                            func.sum(ApiCallStat.rate_limited)).where(*calls_where)
                     .group_by(ApiCallStat.provider, ApiCallStat.endpoint).order_by(calls_sum.desc()).limit(TOP_ENDPOINTS)).all()]

    # Par utilisateur : email seulement ; None = appels sans utilisateur (workers, visiteurs)
    emails = dict(db.exec(select(User.id, User.email)).all())
    users: dict = {}

    def user_row(user_id):
        key = user_id if user_id in emails else None
        return users.setdefault(key, {"user": str(key) if key is not None else SYSTEM, "email": emails.get(key),
                                      "calls": 0, "errors": 0, "rate_limited": 0, "by_provider": {},
                                      "tasks": 0, "avg_wait_ms": None, "_wait": 0})

    for user_id, provider, c, e, r in db.exec(
            select(ApiCallStat.user_id, ApiCallStat.provider, func.sum(ApiCallStat.calls), func.sum(ApiCallStat.errors),
                   func.sum(ApiCallStat.rate_limited)).where(*calls_where)
            .group_by(ApiCallStat.user_id, ApiCallStat.provider)).all():
        row = user_row(user_id)
        row["calls"] += int(c)
        row["errors"] += int(e)
        row["rate_limited"] += int(r)
        row["by_provider"][provider] = row["by_provider"].get(provider, 0) + int(c)
    for user_id, tasks, wait in db.exec(
            select(SpotifyQueueStat.user_id, func.sum(SpotifyQueueStat.tasks), func.sum(SpotifyQueueStat.wait_ms))
            .where(*queue_where).group_by(SpotifyQueueStat.user_id)).all():
        row = user_row(user_id)
        row["tasks"] += int(tasks)
        row["_wait"] += int(wait)
    for row in users.values():
        row["avg_wait_ms"] = round(row.pop("_wait") / row["tasks"]) if row["tasks"] else None
    by_user = sorted(users.values(), key=lambda r: r["calls"], reverse=True)

    # File Spotify : attente moyenne entre la demande et le départ réel de l'appel, par tâche
    task_rows = db.exec(select(SpotifyQueueStat.task, func.sum(SpotifyQueueStat.tasks), func.sum(SpotifyQueueStat.wait_ms),
                               func.max(SpotifyQueueStat.max_wait_ms), func.sum(SpotifyQueueStat.run_ms))
                        .where(*queue_where).group_by(SpotifyQueueStat.task)).all()
    tasks_total = sum(int(n) for _, n, *_ in task_rows)
    wait_total = sum(int(w) for _, _, w, *_ in task_rows)
    queue = {
        "tasks": tasks_total,
        "avg_wait_ms": round(wait_total / tasks_total) if tasks_total else None,
        "max_wait_ms": max((int(m) for *_, m, _ in task_rows), default=None),
        "avg_run_ms": round(sum(int(r) for *_, r in task_rows) / tasks_total) if tasks_total else None,
        "by_task": sorted(({"task": t, "tasks": int(n), "avg_wait_ms": round(w / n), "max_wait_ms": int(m),
                            "avg_run_ms": round(r / n)} for t, n, w, m, r in task_rows if n),
                          key=lambda row: row["tasks"], reverse=True),
    }

    return {"hours": hours, "since": since, "providers": providers, "series": list(series.values()),
            "totals": totals, "endpoints": endpoints, "users": by_user, "queue": queue}


@router.get("/api-queue")
def api_queue(db: Session = Depends(get_session)):
    """Files d'attente en direct (Spotify, MusicBrainz) : appel en cours et appels en attente, avec l'email du demandeur."""
    now = _now()
    entries = api_calls.queue_snapshot()
    sessions = {e["session"] for e in entries if e["session"]}
    emails = dict(db.exec(select(User.session_id, User.email).where(User.session_id.in_(sessions))).all()) if sessions else {}

    def item(entry, since):
        return {"task": entry["task"], "email": emails.get(entry["session"]),
                "seconds": round((now - entry[since]).total_seconds(), 1)}

    queues = []
    for name in QUEUES:
        mine = [e for e in entries if e["queue"] == name]
        waiting = [e for e in mine if e["started_at"] is None]
        running = next((e for e in mine if e["started_at"] is not None), None)
        queues.append({"queue": name, "waiting_count": len(waiting),
                       "oldest_wait_s": item(waiting[0], "requested_at")["seconds"] if waiting else None,
                       "running": item(running, "started_at") if running else None,
                       "waiting": [item(e, "requested_at") for e in waiting[:50]]})
    return {"at": now, "queues": queues}
