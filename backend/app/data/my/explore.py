from calendar import monthrange
from datetime import date, datetime, time, timedelta, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import and_, func, or_
from sqlmodel import Session, select

from app.auth.utils.auth_utils import get_current_user_id
from app.database import get_session
from app.models import Album, Artist, MusicProvider, Track, TrackHistory

router = APIRouter()
UserId = Annotated[int, Depends(get_current_user_id)]
Database = Annotated[Session, Depends(get_session)]
PAGE_SIZE = 40


def day_bounds(start: date, end: date):
    if start > end or end == date.max:
        raise HTTPException(422, "Période invalide")
    return datetime.combine(start, time.min), datetime.combine(end + timedelta(days=1), time.min)


def _play_rows():
    return (select(TrackHistory.id, TrackHistory.played_at, TrackHistory.ms_played, TrackHistory.provider,
                   Track.id.label("track_id"), Track.title, Artist.id.label("artist_id"), Artist.name.label("artist"),
                   Album.id.label("album_id"), Album.name.label("album"))
            .select_from(TrackHistory).join(Track, Track.id == TrackHistory.track_id)
            .outerjoin(Artist, Artist.id == func.coalesce(TrackHistory.artist_id, Track.artist_id))
            .outerjoin(Album, Album.id == func.coalesce(TrackHistory.album_id, Track.album_id)))


def _play_dict(row):
    return {"id": row.id, "played_at": row.played_at.replace(tzinfo=timezone.utc), "ms_played": row.ms_played,
            "provider": row.provider, "track": {"id": row.track_id, "name": row.title},
            "artist": {"id": row.artist_id, "name": row.artist} if row.artist_id is not None else None,
            "album": {"id": row.album_id, "name": row.album} if row.album_id is not None else None}


@router.get("/journal")
def journal(user_id: UserId, db: Database, month: date, start: date | None = None, end: date | None = None,
            track: Annotated[str, Query(max_length=100)] = "", artist: Annotated[str, Query(max_length=100)] = "",
            album: Annotated[str, Query(max_length=100)] = "", provider: MusicProvider | None = None,
            before: Annotated[int | None, Query(gt=0)] = None):
    first = month.replace(day=1)
    last = first.replace(day=monthrange(first.year, first.month)[1])
    month_start, month_end = day_bounds(first, last)
    filters = [TrackHistory.user_id == user_id]
    if track.strip():
        filters.append(Track.title.icontains(track.strip(), autoescape=True))
    if artist.strip():
        filters.append(Artist.name.icontains(artist.strip(), autoescape=True))
    if album.strip():
        filters.append(Album.name.icontains(album.strip(), autoescape=True))
    if provider:
        filters.append(TrackHistory.provider == provider)

    day = func.date(TrackHistory.played_at)
    calendar = db.exec(_play_rows().with_only_columns(day, func.count(), maintain_column_froms=True)
                       .where(*filters, TrackHistory.played_at >= month_start, TrackHistory.played_at < month_end)
                       .group_by(day)).all()
    if start and end and start > end:
        raise HTTPException(422, "Période invalide")
    if start:
        filters.append(TrackHistory.played_at >= datetime.combine(start, time.min))
    if end:
        filters.append(TrackHistory.played_at < day_bounds(end, end)[1])
    if before:
        cursor = db.exec(select(TrackHistory.played_at).where(TrackHistory.id == before, TrackHistory.user_id == user_id)).first()
        if cursor is None:
            raise HTTPException(404, "Écoute introuvable")
        filters.append(or_(TrackHistory.played_at < cursor, and_(TrackHistory.played_at == cursor, TrackHistory.id < before)))

    rows = db.exec(_play_rows().where(*filters).order_by(TrackHistory.played_at.desc(), TrackHistory.id.desc())
                   .limit(PAGE_SIZE + 1)).all()
    return {"calendar": {str(day): count for day, count in calendar},
            "plays": [_play_dict(row) for row in rows[:PAGE_SIZE]],
            "next_cursor": rows[PAGE_SIZE - 1].id if len(rows) > PAGE_SIZE else None}


@router.get("/search")
def search_library(user_id: UserId, db: Database, q: Annotated[str, Query(min_length=2, max_length=100)]):
    results = []
    if len(q.strip()) < 2:
        return results
    for model, name, history_id, kind in (
        (Track, Track.title, TrackHistory.track_id, "track"),
        (Artist, Artist.name, TrackHistory.artist_id, "artist"),
        (Album, Album.name, TrackHistory.album_id, "album"),
    ):
        owned = select(TrackHistory.id).where(TrackHistory.user_id == user_id, history_id == model.id).exists()
        rows = db.exec(select(model.id, name).where(name.icontains(q.strip(), autoescape=True), owned)
                       .order_by(func.lower(name), model.id).limit(6)).all()
        results.extend({"id": item_id, "name": title, "type": kind} for item_id, title in rows)
    return results
