from pydantic import BaseModel
from typing import List
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from sqlalchemy.orm import joinedload, selectinload
from sqlalchemy import func, select
from typing import List
from app.database import get_session
from app.models import Album, Track, TrackHistory
from app.utils.durations import OVERSHOOT_TOLERANCE_MS, cap_small_overshoots

class TrackHistoryInfo(BaseModel):
    id: int
    ms_played: int

class TrackInfo(BaseModel):
    id: int
    duration_ms: int
    title: str
    history: List[TrackHistoryInfo]

    class Config:
        from_attributes = True

router = APIRouter(prefix="/errors")

def _conflict_track_ids(db, limit: int, offset: int):
    """
    Ids des titres dont une écoute dépasse la durée de plus que la tolérance (lecture seule), ordre déterministe.
    Les petits dépassements sont corrigés automatiquement (POST /errors/normalize) ; une durée de 0 signifie
    « inconnue de Spotify » et n'est pas un conflit.
    """
    excess = TrackHistory.ms_played - Track.duration_ms
    q = (
        select(Track.id)
        .join(TrackHistory, TrackHistory.track_id == Track.id)
        .where(Track.duration_ms > 0, excess > OVERSHOOT_TOLERANCE_MS)
        .group_by(Track.id)
        .order_by(func.min(excess).asc(), Track.id.asc())
        .offset(offset).limit(limit)
    )
    return list(db.execute(q).scalars().all())


@router.get("", response_model=List[TrackInfo])
def get_tracks_with_errors(
    db: Session = Depends(get_session),
    limit: int = Query(default=250, ge=1, le=1000),
    offset: int = Query(default=0, ge=0)
):
    """Lecture seule : titres dont une écoute dépasse la durée de plus de OVERSHOOT_TOLERANCE_MS, à corriger à la main."""
    ids = _conflict_track_ids(db, limit, offset)
    if not ids:
        return []
    tracks = db.execute(
        select(Track)
        .where(Track.id.in_(ids))
        .options(
            selectinload(Track.history),
            joinedload(Track.album).joinedload(Album.artist),
        )
    ).scalars().unique().all()
    by_id = {t.id: t for t in tracks}

    final_tracks = []
    for tid in ids:
        track = by_id[tid]
        remaining = sorted((h for h in track.history if h.ms_played > track.duration_ms), key=lambda h: h.id)
        final_tracks.append({
            "id": track.id,
            "title": track.title,
            "duration_ms": track.duration_ms,
            "artist_name": track.album.artist.name if track.album and track.album.artist else "Inconnu",
            "album_name": track.album.name if track.album else "Inconnu",
            "history": remaining,
        })
    return final_tracks


@router.post("/normalize")
def normalize_track_errors(db: Session = Depends(get_session)):
    """Ramène à la durée du titre toutes les écoutes qui la dépassent d'au plus OVERSHOOT_TOLERANCE_MS (une requête)."""
    updated = cap_small_overshoots(db)
    db.commit()
    return {"history_updated": updated, "tolerance_ms": OVERSHOOT_TOLERANCE_MS}

@router.post("")
def update_track_errors(data: TrackInfo, db: Session = Depends(get_session)):
    try:
        # 1. Update de la durée du morceau
        track = db.query(Track).filter(Track.id == data.id).first()
        if not track: raise HTTPException(status_code=404, detail="Track not found")
        
        track.duration_ms = data.duration_ms

        # 2. Update de chaque historique envoyé
        for h_data in data.history:
            history_item = db.query(TrackHistory).filter(
                TrackHistory.id == h_data.id,
                TrackHistory.track_id == data.id
            ).first()
            
            if history_item: history_item.ms_played = h_data.ms_played

        db.commit()
        return {"message": "Update successful"}

    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))