import asyncio
import datetime
import json
import math
from typing import List
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File
from starlette.concurrency import run_in_threadpool
from sqlmodel import Session, select
from app.database import get_session
from app.models import MusicProvider, Track, TrackHistory, TrackMapping
from .workers.spotify.SpotifyWorker import spotify_worker
from .spotify_enrichment import get_enrichment_status, SpotifyEnrichmentResponse
from .batches import record_batch, start_batch
from app.response_message import UploadSuccessResponse
from app.auth.utils.auth_utils import get_current_user_id
from app.utils.progress_manager import set_progress

router = APIRouter()

MIN_MS_PLAYED = 30000
PRELOAD_BATCH = 500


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
    try: dt_obj = datetime.datetime.fromisoformat(ts.replace("Z", "+00:00")).replace(tzinfo=None)
    except ValueError: return None
    title = entry.get("master_metadata_track_name")
    return track_spotify_id, dt_obj, int(ms), title if isinstance(title, str) else ""


def parse_spotify_file(content: bytes):
    """Décode un fichier d'export : liste d'entrées, ou ValueError si vide / JSON invalide / pas une liste."""
    if not content or not content.strip(): raise ValueError("fichier vide")
    try: data = json.loads(content)
    except (ValueError, UnicodeDecodeError): raise ValueError("JSON invalide")
    if not isinstance(data, list): raise ValueError("le JSON doit être une liste d'écoutes")
    return data


@router.post("", response_model=UploadSuccessResponse)
async def upload_spotify_json(
    files: List[UploadFile] = File(...),
    user_id: int = Depends(get_current_user_id),
    db: Session = Depends(get_session),
    transfer_id: UUID | None = None,
):
    set_progress(user_id, 5, transfer_id)
    try:
        return await _import_spotify(files, user_id, db, transfer_id)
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
    all_files_data = []
    total_entries = 0
    for file in files:
        try: data = parse_spotify_file(await file.read())
        except ValueError as e:
            raise HTTPException(status_code=400, detail=f"{file.filename or 'fichier'} : {e}")
        all_files_data.append(data)
        total_entries += len(data)

    result = await run_in_threadpool(_save_spotify, all_files_data, total_entries, user_id, db, transfer_id)
    await spotify_worker.repair_metadata()
    return result


def _save_spotify(all_files_data, total_entries, user_id, db, transfer_id=None):
    batch = start_batch(db, user_id, MusicProvider.SPOTIFY)

    # Déduplication sur (played_at, track_id), comme refresh_history
    existing_history = {(r[0].replace(tzinfo=None), r[1]) for r in db.exec(select(TrackHistory.played_at, TrackHistory.track_id).where(TrackHistory.user_id == user_id)).all() if r[0]}
    spotify_mappings = {m[0]: m[1] for m in db.exec(select(TrackMapping.provider_id, TrackMapping.track_id).where(TrackMapping.provider == MusicProvider.SPOTIFY)).all()}

    # Précharge (par lots IN) les titres déjà connus et concernés par l'import : plus de db.get par entrée
    needed = {p[0] for raw in all_files_data for e in raw if (p := parse_spotify_entry(e))}
    needed_ids = list({spotify_mappings[i] for i in needed if i in spotify_mappings})
    track_info = {}
    for i in range(0, len(needed_ids), PRELOAD_BATCH):
        chunk = needed_ids[i:i + PRELOAD_BATCH]
        for t_id, art_id, alb_id in db.exec(select(Track.id, Track.artist_id, Track.album_id).where(Track.id.in_(chunk))).all():
            track_info[t_id] = (art_id, alb_id)

    processed_count = 0
    skipped_count = 0
    duplicate_count = 0
    seen = 0
    history_to_insert = []

    set_progress(user_id, 10, transfer_id)

    for raw_data in all_files_data:
        for entry in raw_data:
            seen += 1
            parsed = parse_spotify_entry(entry)
            if parsed is None:
                skipped_count += 1
                continue
            track_spotify_id, dt_obj, ms, title = parsed

            track_id = spotify_mappings.get(track_spotify_id)
            if track_id is not None and (dt_obj, track_id) in existing_history:
                duplicate_count += 1
                continue

            processed_count += 1
            if processed_count % 2500 == 0:
                set_progress(user_id, min(10 + int((seen / max(total_entries, 1)) * 70), 90), transfer_id)

            # Titre déjà connu : on ajoute une écoute avec ses artiste/album ; sinon on crée le titre (enrichi ensuite par le worker)
            if track_id is not None:
                artist_id, album_id = track_info.get(track_id, (None, None))
            else:
                artist_id = album_id = None
                new_track = Track(title=title)
                db.add(new_track)
                db.flush()
                track_id = new_track.id
                spotify_mappings[track_spotify_id] = track_id
                db.add(TrackMapping(provider=MusicProvider.SPOTIFY, provider_id=track_spotify_id, track_id=track_id))

            history_to_insert.append(TrackHistory(
                user_id=user_id,
                import_batch_id=batch.id,
                track_id=track_id,
                artist_id=artist_id,
                album_id=album_id,
                played_at=dt_obj,
                ms_played=ms,
                provider=MusicProvider.SPOTIFY
            ))
            existing_history.add((dt_obj, track_id))

            # Vider le lot intermédiaire tout en gardant l'envoi atomique.
            if len(history_to_insert) >= 5000:
                db.add_all(history_to_insert)
                db.flush()
                history_to_insert = []

    if history_to_insert:
        db.add_all(history_to_insert)

    record_batch(batch, added=processed_count, duplicates=duplicate_count, skipped=skipped_count)
    db.commit()

    info = f"{skipped_count} entrée(s) ignorée(s) (invalides ou < 30 s)" if skipped_count else None
    return {"status": "success", "added": processed_count, "duplicates": duplicate_count, "skipped": skipped_count, "info": info}
