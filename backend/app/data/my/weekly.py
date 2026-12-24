from datetime import date, timedelta

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import case, func
from sqlmodel import Session, select

from app.auth.utils.auth_utils import get_current_user_id
from app.database import get_session
from app.models import Artist, Track, TrackHistory
from app.utils.user_time import day_start_utc, local_date, local_today

router = APIRouter()


class WeeklyArtist(BaseModel):
    id: int
    name: str
    image: str | None = None


class RisingArtist(WeeklyArtist):
    extra_streams: int


class WeeklyDay(BaseModel):
    date: date
    minutes: float


class WeeklyStatsResponse(BaseModel):
    start_date: date
    end_date: date
    minutes: float
    previous_minutes: float
    rising_artist: RisingArtist | None
    discoveries: list[WeeklyArtist]
    # Minutes de chacun des sept jours, du plus ancien au plus récent (jours sans écoute compris)
    daily: list[WeeklyDay]


@router.get("", response_model=WeeklyStatsResponse)
def get_weekly(user_id: int = Depends(get_current_user_id), db: Session = Depends(get_session)):
    return get_weekly_stats(db, user_id, local_today())


def get_weekly_stats(db: Session, user_id: int, today: date) -> WeeklyStatsResponse:
    # Jours locaux de l'utilisateur, convertis en bornes UTC (l'historique est en UTC naïf), fin exclusive
    start_date = today - timedelta(days=6)
    start = day_start_utc(start_date)
    previous_start = day_start_utc(start_date - timedelta(days=7))
    end = day_start_utc(today + timedelta(days=1))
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
        select(Artist.id, Artist.name, increase, Artist.image_url)
        .select_from(TrackHistory)
        .join(Track, Track.id == TrackHistory.track_id)
        .join(Artist, Artist.id == played_artist_id)
        .where(
            TrackHistory.user_id == user_id,
            TrackHistory.played_at >= previous_start,
            TrackHistory.played_at < end,
        )
        .group_by(Artist.id, Artist.name, Artist.image_url)
        .having(previous_streams > 0, increase > 0)
        .order_by(increase.desc(), current_streams.desc(), Artist.id)
        .limit(1)
    ).first()

    first_play = func.min(TrackHistory.played_at)
    discoveries = db.exec(
        select(Artist.id, Artist.name, Artist.image_url)
        .select_from(TrackHistory)
        .join(Track, Track.id == TrackHistory.track_id)
        .join(Artist, Artist.id == played_artist_id)
        .where(TrackHistory.user_id == user_id, TrackHistory.played_at < end)
        .group_by(Artist.id, Artist.name, Artist.image_url)
        .having(first_play >= start)
        .order_by(first_play.desc(), Artist.id)
        .limit(3)
    ).all()

    # func.date renvoie une date sous PostgreSQL et une chaîne sous SQLite : comparaison par texte ISO
    day = local_date(TrackHistory.played_at)
    per_day = dict(
        (str(played_on)[:10], ms or 0)
        for played_on, ms in db.exec(
            select(day, func.sum(TrackHistory.ms_played))
            .where(TrackHistory.user_id == user_id, TrackHistory.played_at >= start, TrackHistory.played_at < end)
            .group_by(day)
        ).all()
    )
    week_days = [start_date + timedelta(days=offset) for offset in range(7)]

    return WeeklyStatsResponse(
        start_date=start_date,
        end_date=today,
        minutes=round((totals[0] or 0) / 60000, 1),
        previous_minutes=round((totals[1] or 0) / 60000, 1),
        rising_artist=RisingArtist(id=rising[0], name=rising[1], extra_streams=rising[2], image=rising[3]) if rising else None,
        discoveries=[WeeklyArtist(id=artist_id, name=name, image=image) for artist_id, name, image in discoveries],
        daily=[WeeklyDay(date=d, minutes=round(per_day.get(d.isoformat(), 0) / 60000, 1)) for d in week_days],
    )
