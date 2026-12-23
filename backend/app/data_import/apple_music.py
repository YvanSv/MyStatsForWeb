from typing import List
from fastapi import APIRouter, Depends, Query
from sqlmodel import Session
from pydantic import BaseModel
from app.response_message import UploadSuccessResponse
from app.auth.utils.auth_utils import get_current_user_id
from app.database import get_session
from app.analytics import record_event
from app.models import MusicProvider, Track, TrackHistory, TrackMapping
from app.utils.durations import cap_small_overshoots
from .workers.AppleMusicWorker import apple_music_worker
from starlette.concurrency import run_in_threadpool
from uuid import UUID
from .batches import record_batch, start_batch
from .history import existing_plays, mapped_tracks, parse_played_at

class AppleImportSchema(BaseModel):
    apple_track_id: str
    song_name: str
    artist_name: str
    played_at: str
    ms_played: int

def build_track_title(artist_name: str, song_name: str) -> str:
    """Titre enregistré pour une piste Apple : « Artiste - Titre », ou le titre seul quand l'artiste est inconnu."""
    artist, song = (artist_name or "").strip(), (song_name or "").strip()
    return f"{artist} - {song}" if artist else song

router = APIRouter()

@router.post("", response_model=UploadSuccessResponse)
async def upload_apple_json(
    files: List[AppleImportSchema],
    batch_key: UUID | None = None,
    skipped_rows: int = Query(0, ge=0),
    user_id: int = Depends(get_current_user_id),
    db: Session = Depends(get_session)
):
    if not files and not skipped_rows: return {"status": "success", "added": 0}

    result = await run_in_threadpool(_save_apple, files, batch_key, skipped_rows, user_id, db)
    if files:
        record_event(db, "import", user_id, {"provider": "apple", "added": result.get("added", 0)})
    if files:
        await apple_music_worker.repair_metadata()
    return result


def _save_apple(files, batch_key, skipped_rows, user_id, db):
    batch = start_batch(db, user_id, MusicProvider.APPLE_MUSIC, batch_key)
    if not files:
        record_batch(batch, added=0, duplicates=0, skipped=skipped_rows)
        db.commit()
        return {"status": "success", "added": 0, "duplicates": 0, "skipped": skipped_rows}

    parsed_entries = []
    for item in files:
        if item.ms_played < 30000:
            continue
        try:
            played_at = parse_played_at(item.played_at)
        except (ValueError, OverflowError):
            continue
        parsed_entries.append((item, played_at))

    tracks = mapped_tracks(db, MusicProvider.APPLE_MUSIC, (item.apple_track_id for item, _ in parsed_entries))
    known_plays = existing_plays(db, user_id, (
        (played_at, tracks[item.apple_track_id].id)
        for item, played_at in parsed_entries if item.apple_track_id in tracks
    ), provider=MusicProvider.APPLE_MUSIC)

    duplicate_count = 0
    skipped_count = skipped_rows + len(files) - len(parsed_entries)
    history_to_insert = []

    for item, played_at in parsed_entries:
        track = tracks.get(item.apple_track_id)
        if track is not None and (played_at, track.id) in known_plays:
            duplicate_count += 1
            continue

        if track is None:
            track = Track(title=build_track_title(item.artist_name, item.song_name))
            db.add(track)
            db.flush()
            tracks[item.apple_track_id] = track
            db.add(TrackMapping(
                provider=MusicProvider.APPLE_MUSIC,
                provider_id=item.apple_track_id,
                track_id=track.id
            ))

        history_to_insert.append(TrackHistory(
            user_id=user_id,
            import_batch_id=batch.id,
            track_id=track.id,
            played_at=played_at,
            ms_played=item.ms_played,
            provider=MusicProvider.APPLE_MUSIC,
            artist_id=track.artist_id,
            album_id=track.album_id
        ))
        known_plays.add((played_at, track.id))

    if history_to_insert:
        db.add_all(history_to_insert)
        db.flush()
    cap_small_overshoots(db, (track.id for track in tracks.values()))

    added_count = len(history_to_insert)
    record_batch(batch, added=added_count, duplicates=duplicate_count, skipped=skipped_count)
    db.commit()
    
    return {"status": "success", "added": added_count, "duplicates": duplicate_count, "skipped": skipped_count}
