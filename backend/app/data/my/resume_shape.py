"""Données du résumé pour les widgets graphiques, visuels et souvenirs.

played_at est stocké en UTC ; heures, jours et dates sont découpés dans le fuseau de l'utilisateur.
"""
from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import Float, cast, extract, func
from sqlalchemy.orm import Session

from app.models import Album, Artist, Track, TrackHistory
from app.utils.rating import get_formulas
from app.utils.user_time import local_date, local_ts

GALLERY_ALBUMS = 16
GALLERY_ARTISTS = 9


def _in_period(query, lifetime: bool, start, end):
    if lifetime: return query
    return query.filter(TrackHistory.played_at >= start, TrackHistory.played_at < end)


def _iso_day(value) -> str:
    # func.date renvoie une chaîne sous SQLite et un objet date sous PostgreSQL
    return value.isoformat()[:10] if hasattr(value, "isoformat") else str(value)[:10]


def shift_year(moment: Optional[datetime]) -> Optional[datetime]:
    """Même instant un an plus tôt (le 29 février devient le 28) ; None avant l'an 1."""
    if moment is None or moment.year <= 1: return None
    try:
        return moment.replace(year=moment.year - 1)
    except ValueError:
        return moment.replace(year=moment.year - 1, day=28)


def hourly_streams(db: Session, user_id: int, lifetime: bool, start, end) -> list[int]:
    """Écoutes par heure locale de la journée (0 à 23)."""
    hour = extract("hour", local_ts(TrackHistory.played_at))
    rows = _in_period(db.query(hour, func.count(TrackHistory.id)).filter(TrackHistory.user_id == user_id), lifetime, start, end).group_by(hour).all()
    result = [0] * 24
    for h, count in rows: result[int(h) % 24] = count
    return result


def weekday_streams(db: Session, user_id: int, lifetime: bool, start, end) -> list[int]:
    """Écoutes par jour de la semaine (local), lundi en premier."""
    dow = extract("dow", local_ts(TrackHistory.played_at))  # 0 = dimanche sous PostgreSQL comme SQLite
    rows = _in_period(db.query(dow, func.count(TrackHistory.id)).filter(TrackHistory.user_id == user_id), lifetime, start, end).group_by(dow).all()
    result = [0] * 7
    for d, count in rows: result[(int(d) + 6) % 7] = count
    return result


def daily_activity(db: Session, user_id: int, lifetime: bool, start, end) -> list[dict]:
    """Écoutes et minutes de chaque jour écouté, par date croissante."""
    day = local_date(TrackHistory.played_at)
    rows = _in_period(
        db.query(day, func.count(TrackHistory.id), func.sum(TrackHistory.ms_played)).filter(TrackHistory.user_id == user_id),
        lifetime, start, end,
    ).group_by(day).order_by(day).all()
    return [{"date": _iso_day(d), "streams": count, "minutes": int((ms or 0) / 60000)} for d, count, ms in rows]


def average_engagement(db: Session, user_id: int, lifetime: bool, start, end) -> Optional[float]:
    """Part des morceaux réellement écoutée (temps écouté / durée des morceaux), en %, plafonnée à 100."""
    q = (db.query(cast(func.sum(TrackHistory.ms_played), Float), cast(func.sum(Track.duration_ms), Float))
         .join(Track, Track.id == TrackHistory.track_id)
         .filter(TrackHistory.user_id == user_id, Track.duration_ms > 0))
    played, duration = _in_period(q, lifetime, start, end).one()
    if not duration: return None
    return round(min(100.0, 100 * (played or 0) / duration), 1)


def first_play(db: Session, user_id: int, lifetime: bool, start, end) -> Optional[dict]:
    """Premier titre écouté de la période."""
    row = _in_period(
        db.query(Track.title, Artist.name, Album.image_url, TrackHistory.played_at)
        .join(Track, Track.id == TrackHistory.track_id)
        .outerjoin(Artist, Artist.id == Track.artist_id)
        .outerjoin(Album, Album.id == Track.album_id)
        .filter(TrackHistory.user_id == user_id),
        lifetime, start, end,
    ).order_by(TrackHistory.played_at, TrackHistory.id).first()
    if not row: return None
    # Instant UTC explicite : le navigateur l'affiche dans son fuseau
    return {"name": row[0], "artist": row[1], "image": row[2],
            "played_at": row[3].replace(tzinfo=timezone.utc) if row[3] else None}


def longest_repeat(db: Session, user_id: int, lifetime: bool, start, end) -> Optional[dict]:
    """Titre écouté le plus de fois d'affilée sur la période (au moins 2 fois)."""
    ids = [r[0] for r in _in_period(
        db.query(TrackHistory.track_id).filter(TrackHistory.user_id == user_id), lifetime, start, end,
    ).order_by(TrackHistory.played_at, TrackHistory.id).yield_per(5000)]
    best_id, best, run = None, 1, 0
    for i, track_id in enumerate(ids):
        run = run + 1 if i and ids[i - 1] == track_id else 1
        if run > best: best_id, best = track_id, run
    if best_id is None: return None
    row = (db.query(Track.title, Artist.name, Album.image_url)
           .outerjoin(Artist, Artist.id == Track.artist_id).outerjoin(Album, Album.id == Track.album_id)
           .filter(Track.id == best_id).first())
    return {"name": row[0], "artist": row[1], "image": row[2], "count": best} if row else None


def get_shape_stats(db: Session, user_id: int, range: str, start, end, top_entities) -> dict:
    """Champs additionnels du résumé ; `top_entities` est resume.get_top_entities (évite l'import circulaire)."""
    lifetime = range == "lifetime" or not (start and end)
    f_track, f_album, f_artist = get_formulas()
    streams = func.count(TrackHistory.id)

    def gallery(formula, model, limit):
        return [row for row in top_entities(db, user_id, range, start, end, formula, streams, model, model.id, limit) if row.image]

    year_ago_top = None
    year_start, year_end = shift_year(start), shift_year(end)
    if not lifetime and year_start and year_end:
        rows = top_entities(db, user_id, range, year_start, year_end, f_track, streams, Track, Track.id, 1)
        year_ago_top = rows[0] if rows else None

    return {
        "hourly": hourly_streams(db, user_id, lifetime, start, end),
        "weekdays": weekday_streams(db, user_id, lifetime, start, end),
        "daily": daily_activity(db, user_id, lifetime, start, end),
        "engagement": average_engagement(db, user_id, lifetime, start, end),
        "gallery_albums": gallery(f_album, Album, GALLERY_ALBUMS),
        "gallery_artists": gallery(f_artist, Artist, GALLERY_ARTISTS),
        "first_play": first_play(db, user_id, lifetime, start, end),
        "longest_repeat": longest_repeat(db, user_id, lifetime, start, end),
        "year_ago_top": year_ago_top,
    }
