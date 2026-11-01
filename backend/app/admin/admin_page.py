from pydantic import BaseModel
from typing import List
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from sqlalchemy.orm import joinedload, selectinload
from sqlalchemy import func, select, update
from typing import List
from app.database import get_session
from app.models import Album, Track, TrackHistory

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

def _suspect_track_ids(db, limit: int, offset: int, multiple_of_100: bool):
    """Ids des tracks dont une écoute dépasse la durée (lecture seule), ordre déterministe."""
    excess = TrackHistory.ms_played - Track.duration_ms
    cond = (Track.duration_ms % 100 == 0) if multiple_of_100 else (Track.duration_ms % 100 != 0)
    q = (
        select(Track.id)
        .join(TrackHistory, TrackHistory.track_id == Track.id)
        .where(Track.duration_ms.is_not(None), TrackHistory.ms_played > Track.duration_ms, cond)
        .group_by(Track.id)
        .order_by(func.min(excess).asc(), Track.id.asc())
    )
    if limit is not None:
        q = q.offset(offset).limit(limit)
    return list(db.execute(q).scalars().all())


@router.get("", response_model=List[TrackInfo])
def get_tracks_with_errors(
    db: Session = Depends(get_session),
    limit: int = Query(default=250, ge=1, le=1000),
    offset: int = Query(default=0, ge=0)
):
    """Lecture seule : titres à corriger à la main (durée multiple de 100).
    Les durées non multiples de 100 se normalisent via POST /errors/normalize."""
    ids = _suspect_track_ids(db, limit, offset, True)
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
    """Action explicite : pour les tracks dont la durée n'est pas un multiple de 100, plafonne
    ms_played à la durée sur toutes leurs écoutes."""
    ids = _suspect_track_ids(db, None, 0, False)
    updated = 0
    if ids:
        for track in db.execute(select(Track).where(Track.id.in_(ids))).scalars():
            res = db.execute(
                update(TrackHistory)
                .where(TrackHistory.track_id == track.id, TrackHistory.ms_played > track.duration_ms)
                .values(ms_played=track.duration_ms)
            )
            updated += res.rowcount
        db.commit()
    return {"tracks": len(ids), "history_updated": updated}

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

    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))