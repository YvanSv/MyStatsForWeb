from datetime import datetime, timezone
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException
from sqlmodel import Session, delete, select

from app.auth.utils.auth_utils import get_current_user_id
from app.database import get_session
from app.analytics import record_event
from app.models import ImportBatch, MusicProvider, TrackHistory
from .history import lock_user_history

router = APIRouter()


def _now():
    return datetime.now(timezone.utc).replace(tzinfo=None)


def start_batch(db: Session, user_id: int, provider: MusicProvider, key: UUID | None = None):
    lock_user_history(db, user_id)
    batch_key = str(key or uuid4())
    batch = db.exec(select(ImportBatch).where(ImportBatch.user_id == user_id, ImportBatch.key == batch_key)).first()
    if batch:
        if batch.undone_at or batch.provider != provider:
            raise HTTPException(409, "Ce lot d’import est fermé")
        return batch
    batch = ImportBatch(user_id=user_id, provider=provider, key=batch_key, created_at=_now())
    db.add(batch)
    db.flush()
    return batch


def record_batch(batch: ImportBatch, *, added: int, duplicates: int, skipped: int):
    batch.added += added
    batch.duplicates += duplicates
    batch.skipped += skipped


@router.get("/batches")
def list_batches(before: int | None = None, user_id: int = Depends(get_current_user_id), db: Session = Depends(get_session)):
    query = select(ImportBatch).where(ImportBatch.user_id == user_id)
    if before is not None:
        query = query.where(ImportBatch.id < before)
    rows = db.exec(query.order_by(ImportBatch.id.desc()).limit(21)).all()
    return {"batches": [{"id": row.id, "provider": row.provider, "created_at": row.created_at.replace(tzinfo=timezone.utc),
                         "undone_at": row.undone_at.replace(tzinfo=timezone.utc) if row.undone_at else None,
                         "added": row.added, "duplicates": row.duplicates, "skipped": row.skipped}
                        for row in rows[:20]], "next_cursor": rows[19].id if len(rows) > 20 else None}


@router.delete("/batches/{batch_id}")
def undo_batch(batch_id: int, user_id: int = Depends(get_current_user_id), db: Session = Depends(get_session)):
    lock_user_history(db, user_id)
    batch = db.exec(select(ImportBatch).where(ImportBatch.id == batch_id, ImportBatch.user_id == user_id)).first()
    if batch is None:
        raise HTTPException(404, "Lot introuvable")
    if batch.undone_at:
        return {"removed": 0}
    deleted = db.exec(delete(TrackHistory).where(TrackHistory.user_id == user_id, TrackHistory.import_batch_id == batch_id))
    batch.undone_at = _now()
    db.add(batch)
    provider = "apple" if batch.provider == MusicProvider.APPLE_MUSIC else "spotify"
    db.commit()
    record_event(db, "import_undo", user_id, {"provider": provider, "removed": deleted.rowcount})
    return {"removed": deleted.rowcount}
