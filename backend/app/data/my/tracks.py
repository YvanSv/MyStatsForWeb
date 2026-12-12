from app.database import get_session
from app.models import TrackHistory, Track, Artist, Album
from typing import Optional, List
from fastapi import APIRouter, Depends
from sqlalchemy import Date, cast
from sqlmodel import Session
from app.response_message import TrackStatsResponse, TrackMetadataResponse
from app.auth.utils.auth_utils import get_current_user_id
from .utils.metadata import get_entity_stats, get_generic_metadata
from app.utils.rating import get_formulas

router = APIRouter()

@router.get("", response_model=List[TrackStatsResponse])
async def get_user_musics(
    *,
    db: Session = Depends(get_session),
    user_id: int = Depends(get_current_user_id),
    offset: int = 0, limit: int = 50,
    sort: str = "play_count", direction: str = "desc",
    track: str = "", artist: str = "", album: str = "",
    streams_min: int = 0, streams_max: Optional[int] = None,
    minutes_min: float = 0, minutes_max: Optional[float] = None,
    rating_min: float = 0, rating_max: Optional[float] = None,
    engagement_min: float = 0, engagement_max: float = 100,
    date_min: Optional[str] = None, date_max: Optional[str] = None,
):
    f_track, _, _ = get_formulas()

    # Clauses WHERE (Cast explicite en Date pour la performance)
    search_filters = []
    if track: search_filters.append(Track.title.ilike(f"%{track}%"))
    if artist: search_filters.append(Track.artist.has(Artist.name.icontains(artist, autoescape=True)))
    if album: search_filters.append(Track.album.has(Album.name.icontains(album, autoescape=True)))
    if date_min: search_filters.append(cast(TrackHistory.played_at, Date) >= date_min)
    if date_max: search_filters.append(cast(TrackHistory.played_at, Date) <= date_max)

    results = get_entity_stats(db, user_id, Track, Track.id, f_track, locals(), search_filters)

    # Formatage propre
    return [{
        "id": r[0].id,
        "title": r[0].title,
        "artist": r[0].artist.name if r[0].artist else "Inconnu",
        "album": r[0].album.name if r[0].album else "Inconnu",
        "cover": r[0].album.image_url if r[0].album else None,
        "duration_ms": r[0].duration_ms,
        "play_count": r.play_count,
        "total_minutes": r.total_minutes or 0,
        "engagement": min(r.engagement or 0, 100),
        "rating": r.rating or 0
    } for r in results]

@router.get('/metadata', response_model=TrackMetadataResponse)
async def get_user_tracks_metadata(db: Session = Depends(get_session),user_id: int = Depends(get_current_user_id)):
    f_track, _, _ = get_formulas()
    return get_generic_metadata(db, user_id, Track.id, f_track)
