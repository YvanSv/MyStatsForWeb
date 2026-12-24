import asyncio
import json
import math
from typing import List
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File
from starlette.concurrency import run_in_threadpool
from sqlmodel import Session
from app.database import get_session
from app.analytics import record_event
from app.models import MusicProvider, Track, TrackHistory, TrackMapping
from .workers.spotify.SpotifyWorker import spotify_worker
from .spotify_enrichment import get_enrichment_status, SpotifyEnrichmentResponse
from .batches import record_batch, start_batch
from .history import existing_plays, mapped_tracks, parse_played_at
from app.response_message import UploadSuccessResponse
from app.auth.utils.auth_utils import get_current_user_id
from app.auth.import_ticket import get_import_user_id
from app.utils.progress_manager import set_progress
from app.utils.durations import cap_small_overshoots

router = APIRouter()

MIN_MS_PLAYED = 30000


def parse_spotify_entry(entry):
    """Valide/normalise une entrée de l'export Spotify.

    Retourne (spotify_track_id, played_at naïf, ms_played, titre) ou None si l'entrée est invalide
    (non-dict, clé manquante, mauvais type, date illisible) ou doit être ignorée (ms_played null/< 30 s).
    """
    if not isinstance(entry, dict): return None
    uri, ts, ms = entry.get("spotify_track_uri"), entry.get("ts"), entry.get("ms_played")
    if not isinstance(uri, str) or not uri or not isinstance(ts, str) or not ts: return None
    if isinstance(ms, bool) or not isinstance(ms, (int, float)) or ms < MIN_MS_PLAYED: return None
    if isinstance(ms, float) and not math.isfinite(ms): return None
    track_spotify_id = uri.split(":")[-1]
    if not track_spotify_id: return None
    try:
        dt_obj = parse_played_at(ts)
    except (ValueError, OverflowError):
        return None
    title = entry.get("master_metadata_track_name")
    return track_spotify_id, dt_obj, int(ms), title if isinstance(title, str) else ""


def parse_spotify_file(content: bytes):
    """Décode un fichier d'export : liste d'entrées, ou ValueError si vide / JSON invalide / pas une liste."""
    if not content or not content.strip(): raise ValueError("fichier vide")
    try: data = json.loads(content)
    except (ValueError, UnicodeDecodeError): raise ValueError("JSON invalide")
    if not isinstance(data, list): raise ValueError("le JSON doit être une liste d'écoutes")
    return data


def _parse_spotify_entries(content: bytes):
    rows = parse_spotify_file(content)
    return len(rows), [parsed for row in rows if (parsed := parse_spotify_entry(row)) is not None]


@router.post("", response_model=UploadSuccessResponse)
async def upload_spotify_json(
    files: List[UploadFile] = File(...),
    # Appel direct au backend (hors relais /api du site) : cookie de session ou ticket d'import
    user_id: int = Depends(get_import_user_id),
    db: Session = Depends(get_session),
    transfer_id: UUID | None = None,
):
    set_progress(user_id, 5, transfer_id)
    try:
        result = await _import_spotify(files, user_id, db, transfer_id)
        record_event(db, "import", user_id, {"provider": "spotify", "added": result.get("added", 0)})
        return result
    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise HTTPException(status_code=500, detail="Erreur pendant l'import Spotify")
    finally:
        # La progression se termine toujours (succès ou échec) pour ne pas bloquer le WebSocket
        set_progress(user_id, 100, transfer_id)


@router.get("/enrichment", response_model=SpotifyEnrichmentResponse)
def get_spotify_enrichment(user_id: int = Depends(get_current_user_id), db: Session = Depends(get_session)):
    return get_enrichment_status(db, user_id)


async def _import_spotify(files, user_id, db, transfer_id=None):
    await asyncio.sleep(0.1)

    # Lecture et validation des fichiers d'abord : un fichier invalide rejette la requête sans rien écrire
    parsed_entries = []
    total_entries = 0
    for file in files:
        try:
            file_count, entries = await run_in_threadpool(_parse_spotify_entries, await file.read())
        except ValueError as e:
            raise HTTPException(status_code=400, detail=f"{file.filename or 'fichier'} : {e}")
        parsed_entries.extend(entries)
        total_entries += file_count

    result = await run_in_threadpool(_save_spotify, parsed_entries, total_entries, user_id, db, transfer_id)
    await spotify_worker.repair_metadata()
    return result


def _save_spotify(parsed_entries, total_entries, user_id, db, transfer_id=None):
    batch = start_batch(db, user_id, MusicProvider.SPOTIFY)

    tracks = mapped_tracks(db, MusicProvider.SPOTIFY, (track_id for track_id, *_ in parsed_entries))
    known_plays = existing_plays(db, user_id, (
        (played_at, tracks[track_id].id)
        for track_id, played_at, *_ in parsed_entries if track_id in tracks
    ))

    processed_count = 0
    skipped_count = total_entries - len(parsed_entries)
    duplicate_count = 0
    history_to_insert = []

    set_progress(user_id, 10, transfer_id)

    for seen, (track_spotify_id, played_at, ms, title) in enumerate(parsed_entries, start=1):
        if seen % 2500 == 0:
            set_progress(user_id, 10 + int(seen / len(parsed_entries) * 70), transfer_id)

        track = tracks.get(track_spotify_id)
        if track is not None and (played_at, track.id) in known_plays:
            duplicate_count += 1
            continue

        if track is None:
            track = Track(title=title)
            db.add(track)
            db.flush()
            tracks[track_spotify_id] = track
            db.add(TrackMapping(provider=MusicProvider.SPOTIFY, provider_id=track_spotify_id, track_id=track.id))

        history_to_insert.append(TrackHistory(
            user_id=user_id,
            import_batch_id=batch.id,
            track_id=track.id,
            artist_id=track.artist_id,
            album_id=track.album_id,
            played_at=played_at,
            ms_played=ms,
            provider=MusicProvider.SPOTIFY
        ))
        known_plays.add((played_at, track.id))
        processed_count += 1

        # Vider le lot intermédiaire tout en gardant l'envoi atomique.
        if len(history_to_insert) >= 5000:
            db.add_all(history_to_insert)
            db.flush()
            history_to_insert = []

    if history_to_insert:
        db.add_all(history_to_insert)
        db.flush()
    # Arrondis de l'export (écoute complète quelques ms au-dessus de la durée) : corrigés tout de suite
    cap_small_overshoots(db, (track.id for track in tracks.values()))

    record_batch(batch, added=processed_count, duplicates=duplicate_count, skipped=skipped_count)
    db.commit()

    info = f"{skipped_count} entrée(s) ignorée(s) (invalides ou < 30 s)" if skipped_count else None
    return {"status": "success", "added": processed_count, "duplicates": duplicate_count, "skipped": skipped_count, "info": info}
