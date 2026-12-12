from datetime import date, datetime, time, timedelta, timezone

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import case, func
from sqlmodel import Session, select

from app.auth.utils.auth_utils import get_current_user_id
from app.database import get_session
from app.models import Artist, Track, TrackHistory

router = APIRouter()


class WeeklyArtist(BaseModel):
    id: int
    name: str


class RisingArtist(WeeklyArtist):
    extra_streams: int


class WeeklyStatsResponse(BaseModel):
    start_date: date
    end_date: date
    minutes: float
    previous_minutes: float
    rising_artist: RisingArtist | None
    discoveries: list[WeeklyArtist]


@router.get("", response_model=WeeklyStatsResponse)
def get_weekly(user_id: int = Depends(get_current_user_id), db: Session = Depends(get_session)):
    return get_weekly_stats(db, user_id, datetime.now(timezone.utc).date())


def get_weekly_stats(db: Session, user_id: int, today: date) -> WeeklyStatsResponse:
    # L'historique est stocké en UTC naïf. Les deux périodes ont des bornes exclusives en fin.
    start_date = today - timedelta(days=6)
    start = datetime.combine(start_date, time.min)
    previous_start = start - timedelta(days=7)
    end = datetime.combine(today + timedelta(days=1), time.min)
    in_current_week = TrackHistory.played_at >= start

    total_ms = func.sum(case((in_current_week, TrackHistory.ms_played), else_=0))
    previous_ms = func.sum(case((~in_current_week, TrackHistory.ms_played), else_=0))
    totals = db.exec(
        select(total_ms, previous_ms).where(
            TrackHistory.user_id == user_id,
            TrackHistory.played_at >= previous_start,
            TrackHistory.played_at < end,
        )
    ).one()

    # Les écoutes importées avant l'enrichissement peuvent déjà avoir un artiste sur le titre.
    played_artist_id = func.coalesce(TrackHistory.artist_id, Track.artist_id)
    current_streams = func.sum(case((in_current_week, 1), else_=0))
    previous_streams = func.sum(case((~in_current_week, 1), else_=0))
    increase = current_streams - previous_streams
    rising = db.exec(
        select(Artist.id, Artist.name, increase)
        .select_from(TrackHistory)
        .join(Track, Track.id == TrackHistory.track_id)
        .join(Artist, Artist.id == played_artist_id)
        .where(
            TrackHistory.user_id == user_id,
            TrackHistory.played_at >= previous_start,
            TrackHistory.played_at < end,
        )
        .group_by(Artist.id, Artist.name)
        .having(previous_streams > 0, increase > 0)
        .order_by(increase.desc(), current_streams.desc(), Artist.id)
        .limit(1)
    ).first()

    first_play = func.min(TrackHistory.played_at)
    discoveries = db.exec(
        select(Artist.id, Artist.name)
        .select_from(TrackHistory)
        .join(Track, Track.id == TrackHistory.track_id)
        .join(Artist, Artist.id == played_artist_id)
        .where(TrackHistory.user_id == user_id, TrackHistory.played_at < end)
        .group_by(Artist.id, Artist.name)
        .having(first_play >= start)
        .order_by(first_play.desc(), Artist.id)
        .limit(3)
    ).all()

    return WeeklyStatsResponse(
        start_date=start_date,
        end_date=today,
        minutes=round((totals[0] or 0) / 60000, 1),
        previous_minutes=round((totals[1] or 0) / 60000, 1),
        rising_artist=RisingArtist(id=rising[0], name=rising[1], extra_streams=rising[2]) if rising else None,
        discoveries=[WeeklyArtist(id=artist_id, name=name) for artist_id, name in discoveries],
    )
