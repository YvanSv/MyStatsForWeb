from fastapi import APIRouter, Depends, HTTPException
from sqlmodel import Session, select
from starlette.concurrency import run_in_threadpool
from app.auth.utils.auth_utils import get_current_user_id
from app.database import get_session
from app.data_import.history import existing_plays, lock_user_history, mapped_tracks, parse_played_at
from app.models import MusicProvider, Track, TrackHistory, TrackMapping, User, UserAccount
from app.data_import.workers.spotify.SpotifyWorker import spotify_worker
from app.data_import.workers.spotify.utils.spotify_api import get_spotify_users_client
from app.data_import.workers.spotify.utils.spotify_token import get_valid_access_token
from app.data_import.workers.spotify.utils.api_call import run_spotify_task

router = APIRouter()

@router.get('')
async def refresh(user_id: int = Depends(get_current_user_id), db: Session = Depends(get_session)):
    user = db.get(User, user_id)
    if not user: raise HTTPException(status_code=401, detail="Utilisateur introuvable")

    spotify_account = db.exec(select(UserAccount).where(
        UserAccount.user_id == user.id,
        UserAccount.provider == MusicProvider.SPOTIFY
    )).first()
    if not spotify_account:
        raise HTTPException(
            status_code=400,
            detail="Compte Spotify non lié. Impossible de rafraîchir l'historique."
        )

    await refresh_history(user, db)
    return {"status": "success", "message": "Synchronisation terminée."}


async def refresh_history(user: User, session: Session):
    """
    Récupère l'historique récent Spotify et remonte dans le temps jusqu'à trouver une écoute déjà enregistrée.
    """
    user_id = user.id
    sp = get_spotify_users_client(await get_valid_access_token(user, session))
    # Libérer la transaction de lecture avant de contacter Spotify.
    session.rollback()

    before = None
    added = 0
    while True:
        data = await run_spotify_task(sp.current_user_recently_played, limit=50, before=before)
        items = data['items'] if data else []
        if not items: break

        found_known, page_added = await run_in_threadpool(_save_recent_plays, session, user_id, items)
        added += page_added

        # On s'arrête dès qu'on retombe sur une écoute connue ou qu'il n'y a plus de page précédente
        cursors = data.get("cursors")
        if found_known or not cursors or not cursors.get("before"): break
        before = cursors["before"]

    if added: print(f"Ajout de {added} nouvelles écoutes pour l’utilisateur {user_id}")

    # Enrichissement (images d'artistes, etc.)
    await spotify_worker.repair_metadata()
    return True


def _save_recent_plays(session: Session, user_id: int, items: list[dict]) -> tuple[bool, int]:
    entries = []
    for item in items:
        track = item.get("track")
        spotify_id = track.get("id") if track else None
        timestamp = item.get("played_at")
        if not spotify_id or not isinstance(timestamp, str):
            continue
        try:
            played_at = parse_played_at(timestamp)
        except (ValueError, OverflowError):
            continue
        entries.append((spotify_id, played_at, track))

    lock_user_history(session, user_id)
    tracks = mapped_tracks(session, MusicProvider.SPOTIFY, (spotify_id for spotify_id, *_ in entries))
    known_plays = existing_plays(session, user_id, (
        (played_at, tracks[spotify_id].id)
        for spotify_id, played_at, _ in entries if spotify_id in tracks
    ))

    found_known = False
    added = 0
    for spotify_id, played_at, metadata in entries:
        track = tracks.get(spotify_id)
        if track is not None and (played_at, track.id) in known_plays:
            found_known = True
            continue
        if track is None:
            track = Track(title=metadata.get("name") or "")
            session.add(track)
            session.flush()
            tracks[spotify_id] = track
            session.add(TrackMapping(provider=MusicProvider.SPOTIFY, provider_id=spotify_id, track_id=track.id))
            session.flush()
            spotify_worker._update_track_metadata(session, metadata)

        session.add(TrackHistory(
            user_id=user_id,
            track_id=track.id,
            artist_id=track.artist_id,
            album_id=track.album_id,
            played_at=played_at,
            ms_played=metadata.get("duration_ms") or 0,
            provider=MusicProvider.SPOTIFY,
        ))
        known_plays.add((played_at, track.id))
        added += 1

    session.commit()
    return found_known, added
