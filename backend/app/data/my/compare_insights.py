"""
Aspects complémentaires de la comparaison de deux périodes (page /my/compare), chargés à part de /compare :

- moments : écoutes par heure et par jour de la semaine (heure locale de l'utilisateur) ;
- tops : 5 premiers titres, albums et artistes de chaque période, avec leur rang dans l'autre période ;
- habits : part des découvertes, concentration sur le top 10 des artistes, écoute complète, sessions ;
- continuity : part de B passée sur des titres déjà écoutés en A, titres abandonnés et nouveaux favoris.
"""
from datetime import date, timedelta

from fastapi import APIRouter, HTTPException
from sqlalchemy import and_, case, extract, func, or_
from sqlalchemy.orm import aliased
from sqlmodel import select

from app.models import Album, Artist, Track, TrackHistory
from app.utils.user_time import local_ts

from .explore import Database, UserId, day_bounds

router = APIRouter()

TOP_SIZE = 5
CONCENTRATION_ARTISTS = 10
SESSION_GAP = timedelta(minutes=30)
CONTINUITY_SIZE = 5


def _share(part, total):
    return round(part / total, 6) if total else None


def _moments(db, filters, in_a, in_b):
    """Écoutes par heure locale (0-23) et par jour de la semaine (lundi en premier), pour A et B."""
    played = local_ts(TrackHistory.played_at)
    out = {}
    for name, part, size, index in (("hourly", extract("hour", played), 24, lambda v: int(v) % 24),
                                     ("weekdays", extract("dow", played), 7, lambda v: (int(v) + 6) % 7)):
        rows = db.exec(select(part, func.sum(case((in_a, 1), else_=0)), func.sum(case((in_b, 1), else_=0)))
                       .where(*filters).group_by(part)).all()
        a, b = [0] * size, [0] * size
        for value, count_a, count_b in rows:
            a[index(value)] += int(count_a or 0)
            b[index(value)] += int(count_b or 0)
        out[name] = {"a": a, "b": b}
    return out


def _links(row):
    """Artiste (colonnes 3 et 6) et album (colonnes 7 et 8) d'un titre ou d'un album, pour les liens vers leurs fiches."""
    extra = list(row[6:9]) + [None] * (3 - len(row[6:9]))
    return {"artist": row[3], "artist_id": extra[0], "album_id": extra[1], "album": extra[2]}


def _tops(db, filters, in_a, in_b):
    """Top 5 de chaque période par écoutes, avec le rang de chaque élément dans l'autre période (None : absent)."""
    plays_a = func.sum(case((in_a, 1), else_=0)).label("a")
    plays_b = func.sum(case((in_b, 1), else_=0)).label("b")
    owner = aliased(Artist)
    cover = aliased(Album)
    artist_id = func.coalesce(TrackHistory.artist_id, Track.artist_id)
    album_id = func.coalesce(TrackHistory.album_id, Track.album_id)
    base = select().select_from(TrackHistory).join(Track, Track.id == TrackHistory.track_id).where(*filters)
    queries = {
        "tracks": base.outerjoin(cover, cover.id == Track.album_id).outerjoin(owner, owner.id == Track.artist_id)
        .with_only_columns(Track.id, Track.title, cover.image_url, owner.name, plays_a, plays_b, owner.id, cover.id, cover.name)
        .group_by(Track.id, Track.title, cover.image_url, owner.name, owner.id, cover.id, cover.name),
        "albums": base.join(Album, Album.id == album_id).outerjoin(owner, owner.id == Album.artist_id)
        .with_only_columns(Album.id, Album.name, Album.image_url, owner.name, plays_a, plays_b, owner.id)
        .group_by(Album.id, Album.name, Album.image_url, owner.name, owner.id),
        "artists": base.join(Artist, Artist.id == artist_id)
        .with_only_columns(Artist.id, Artist.name, Artist.image_url, Artist.name.label("artist"), plays_a, plays_b)
        .group_by(Artist.id, Artist.name, Artist.image_url),
    }
    out = {}
    for kind, query in queries.items():
        rows = db.exec(query).all()
        totals = {"a": sum(r[4] or 0 for r in rows), "b": sum(r[5] or 0 for r in rows)}
        ranks = {}
        for period, column in (("a", 4), ("b", 5)):
            ordered = sorted((r for r in rows if r[column]), key=lambda r: (-r[column], (r[1] or "").lower(), r[0]))
            ranks[period] = {r[0]: position for position, r in enumerate(ordered, start=1)}
            ranks[f"{period}_rows"] = ordered[:TOP_SIZE]
        out[kind] = {}
        for period, other, column in (("a", "b", 4), ("b", "a", 5)):
            out[kind][period] = [{
                "id": r[0], "name": r[1], "image": r[2], **(_links(r) if kind != "artists" else {"artist": None}),
                "plays": int(r[column]), "share": _share(r[column], totals[period]),
                "rank": ranks[period][r[0]], "other_rank": ranks[other].get(r[0]),
            } for r in ranks[f"{period}_rows"]]
    return out


def _sessions(plays):
    """(nombre de sessions, durée moyenne en ms) : une pause de plus de 30 minutes entre deux écoutes coupe la session."""
    count, total, previous = 0, 0, None
    for played_at, ms in plays:
        if previous is None or played_at - previous > SESSION_GAP:
            count += 1
        total += ms or 0
        previous = played_at
    return count, (round(total / count) if count else None)


def _habits(db, user_id, bounds):
    out = {}
    first_play = (select(TrackHistory.track_id, func.min(TrackHistory.played_at).label("first"))
                  .where(TrackHistory.user_id == user_id).group_by(TrackHistory.track_id).subquery())
    for period, (start, end) in bounds.items():
        in_period = and_(TrackHistory.played_at >= start, TrackHistory.played_at < end)
        total_ms, played_ms, duration_ms = db.exec(
            select(func.sum(TrackHistory.ms_played),
                   func.sum(case((Track.duration_ms > 0, TrackHistory.ms_played), else_=0)),
                   func.sum(case((Track.duration_ms > 0, Track.duration_ms), else_=0)))
            .select_from(TrackHistory).join(Track, Track.id == TrackHistory.track_id)
            .where(TrackHistory.user_id == user_id, in_period)).one()
        total_ms = int(total_ms or 0)
        discovered_ms = db.exec(
            select(func.sum(TrackHistory.ms_played)).select_from(TrackHistory)
            .join(first_play, first_play.c.track_id == TrackHistory.track_id)
            .where(TrackHistory.user_id == user_id, in_period, first_play.c.first >= start, first_play.c.first < end)).one()
        artist_id = func.coalesce(TrackHistory.artist_id, Track.artist_id)
        artist_ms = func.sum(TrackHistory.ms_played)
        top_artists = db.exec(
            select(artist_ms).select_from(TrackHistory).join(Track, Track.id == TrackHistory.track_id)
            .where(TrackHistory.user_id == user_id, in_period, artist_id.is_not(None))
            .group_by(artist_id).order_by(artist_ms.desc()).limit(CONCENTRATION_ARTISTS)).all()
        plays = db.exec(select(TrackHistory.played_at, TrackHistory.ms_played)
                        .where(TrackHistory.user_id == user_id, in_period).order_by(TrackHistory.played_at)).all()
        sessions, average = _sessions(plays)
        out[period] = {
            "discovery_share": _share(int(discovered_ms or 0), total_ms),
            "top10_share": _share(sum(int(ms or 0) for ms in top_artists), total_ms),
            "completion": min(1.0, round(played_ms / duration_ms, 4)) if duration_ms else None,
            "sessions": sessions,
            "avg_session_ms": average,
        }
    return out


def _continuity(db, filters, in_a, in_b):
    plays_a = func.sum(case((in_a, 1), else_=0))
    plays_b = func.sum(case((in_b, 1), else_=0))
    owner = aliased(Artist)
    cover = aliased(Album)
    rows = db.exec(select(Track.id, Track.title, owner.name, cover.image_url, plays_a, plays_b, owner.id, cover.id, cover.name)
                   .select_from(TrackHistory).join(Track, Track.id == TrackHistory.track_id)
                   .outerjoin(owner, owner.id == Track.artist_id).outerjoin(cover, cover.id == Track.album_id)
                   .where(*filters).group_by(Track.id, Track.title, owner.name, cover.image_url, owner.id, cover.id, cover.name)).all()
    total_b = sum(int(r[5] or 0) for r in rows)
    kept_b = sum(int(r[5] or 0) for r in rows if r[4] and r[5])

    def items(only, column):
        chosen = sorted((r for r in rows if r[column] and not r[only]), key=lambda r: (-r[column], (r[1] or "").lower(), r[0]))
        return [{"id": r[0], "name": r[1], "artist": r[2], "artist_id": r[6], "album_id": r[7], "album": r[8], "image": r[3],
                 "plays": int(r[column])} for r in chosen[:CONTINUITY_SIZE]]

    return {"kept_share": _share(kept_b, total_b),
            "common_tracks": sum(1 for r in rows if r[4] and r[5]),
            "dropped": items(5, 4), "new_favorites": items(4, 5)}


@router.get("/compare/insights")
def compare_insights(user_id: UserId, db: Database, start_a: date, end_a: date, start_b: date, end_b: date):
    a_start, a_end = day_bounds(start_a, end_a)
    b_start, b_end = day_bounds(start_b, end_b)
    if max((end_a - start_a).days, (end_b - start_b).days) >= 3660:
        raise HTTPException(422, "Chaque période doit durer au maximum 3 660 jours")
    in_a = and_(TrackHistory.played_at >= a_start, TrackHistory.played_at < a_end)
    in_b = and_(TrackHistory.played_at >= b_start, TrackHistory.played_at < b_end)
    filters = [TrackHistory.user_id == user_id, or_(in_a, in_b)]
    return {
        "moments": _moments(db, filters, in_a, in_b),
        "tops": _tops(db, filters, in_a, in_b),
        "habits": _habits(db, user_id, {"a": (a_start, a_end), "b": (b_start, b_end)}),
        "continuity": _continuity(db, filters, in_a, in_b),
    }
