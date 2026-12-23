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
from app.models import ImportBatch, MusicProvider, UsageEvent, User, UserAccount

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
    since = (now - timedelta(days=days - 1)).replace(hour=0, minute=0, second=0, microsecond=0)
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
    day = func.date(UsageEvent.created_at)
    series = {(since.date() + timedelta(days=i)).isoformat(): {"active_users": 0, "visitors": 0, "page_views": 0,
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
