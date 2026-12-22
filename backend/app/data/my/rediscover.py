"""Playlist « À redécouvrir » : les titres les mieux notés qui n'ont plus été écoutés depuis 6 mois."""
from datetime import datetime, time, timezone
from typing import Annotated

import spotipy
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func
from sqlmodel import Session, select

from app.auth.utils.auth_utils import get_current_user_id
from app.data_import.workers.spotify.utils.api_call import run_spotify_task
from app.data_import.workers.spotify.utils.spotify_api import get_spotify_users_client
from app.data_import.workers.spotify.utils.spotify_token import SpotifyAccountNotLinkedError, get_valid_access_token
from app.database import get_session
from app.models import Album, Artist, MusicProvider, Track, TrackHistory, TrackMapping, User
from app.utils.rating import get_formulas

from .explore import months_before

router = APIRouter()
UserId = Annotated[int, Depends(get_current_user_id)]
Database = Annotated[Session, Depends(get_session)]

PLAYLIST_SIZE = 30
# Réserve de remplaçants : un titre retiré de l'aperçu est remplacé par le suivant sans nouvel appel
CANDIDATES = PLAYLIST_SIZE * 2
MONTHS_WITHOUT_PLAY = 6
SPOTIFY_ADD_CHUNK = 100


def _spotify_ids(track_ids):
    """Un identifiant Spotify par titre (le plus petit s'il y en a plusieurs après fusion)."""
    return (select(TrackMapping.track_id, func.min(TrackMapping.provider_id).label("spotify_id"))
            .where(TrackMapping.provider == MusicProvider.SPOTIFY)
            .where(*([TrackMapping.track_id.in_(track_ids)] if track_ids is not None else []))
            .group_by(TrackMapping.track_id))


@router.get("/rediscover-playlist")
def rediscover_playlist(user_id: UserId, db: Database):
    """
    Titres sans aucune écoute depuis 6 mois, classés par rating (calculé sur toutes leurs écoutes, donc
    uniquement des écoutes de plus de 6 mois), puis par nombre d'écoutes. Seuls les titres connus de Spotify
    sont proposés, puisque la playlist est créée sur Spotify.
    """
    cutoff = months_before(datetime.now(timezone.utc).date(), MONTHS_WITHOUT_PLAY)
    f_track, _, _ = get_formulas()
    latest = func.max(TrackHistory.played_at)
    stats = (select(Track.id.label("id"), f_track.label("rating"), func.count(TrackHistory.id).label("plays"),
                    latest.label("last_played"))
             .select_from(TrackHistory).join(Track, Track.id == TrackHistory.track_id)
             .where(TrackHistory.user_id == user_id)
             .group_by(Track.id).having(latest < datetime.combine(cutoff, time.min)).subquery())
    spotify = _spotify_ids(None).subquery()
    query = (select(stats.c.id, stats.c.rating, stats.c.plays, stats.c.last_played, Track.title,
                    Artist.name, Album.image_url)
             .select_from(stats).join(Track, Track.id == stats.c.id)
             .join(spotify, spotify.c.track_id == stats.c.id)
             .outerjoin(Artist, Artist.id == Track.artist_id).outerjoin(Album, Album.id == Track.album_id)
             .order_by(stats.c.rating.desc(), stats.c.plays.desc(), stats.c.id).limit(CANDIDATES))
    return {
        "size": PLAYLIST_SIZE,
        "cutoff": cutoff,
        "tracks": [{"id": track_id, "name": title, "artist": artist, "cover": cover, "plays": plays,
                    "rating": round(float(rating or 0), 2), "last_date": last.date()}
                   for track_id, rating, plays, last, title, artist, cover in db.exec(query).all()],
    }


class PlaylistCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    description: str = Field(default="", max_length=300)
    track_ids: list[int] = Field(min_length=1, max_length=PLAYLIST_SIZE * 2)

    @field_validator("name", "description", mode="before")
    @classmethod
    def strip(cls, value):
        return value.strip() if isinstance(value, str) else value


@router.post("/rediscover-playlist")
async def create_rediscover_playlist(body: PlaylistCreate, user_id: UserId, db: Database):
    """Crée la playlist (privée) sur le compte Spotify de l'utilisateur, dans l'ordre reçu."""
    user = db.get(User, user_id)
    if not user:
        raise HTTPException(401, "Session invalide")
    wanted = list(dict.fromkeys(body.track_ids))
    # Uniquement des titres que l'utilisateur a écoutés et que Spotify connaît
    listened = select(TrackHistory.track_id).where(TrackHistory.user_id == user_id,
                                                    TrackHistory.track_id.in_(wanted))
    found = dict(db.exec(_spotify_ids(wanted).where(TrackMapping.track_id.in_(listened))).all())
    uris = [f"spotify:track:{found[track_id]}" for track_id in wanted if track_id in found]
    if not uris:
        raise HTTPException(400, "Aucun de ces titres n’est disponible sur Spotify.")

    try:
        token = await get_valid_access_token(user, db)
    except SpotifyAccountNotLinkedError:
        raise HTTPException(400, "Compte Spotify non lié")
    sp = get_spotify_users_client(token)
    try:
        playlist = await run_spotify_task(sp.current_user_playlist_create, body.name, public=False,
                                          description=body.description)
        for start in range(0, len(uris), SPOTIFY_ADD_CHUNK):
            await run_spotify_task(sp.playlist_add_items, playlist["id"], uris[start:start + SPOTIFY_ADD_CHUNK])
    except spotipy.exceptions.SpotifyException as e:
        if e.http_status in (401, 403):
            # Les comptes liés avant l'ajout du scope playlist-modify-private doivent ré-autoriser l'application
            raise HTTPException(409, "Reconnecte ton compte Spotify pour autoriser la création de playlists.")
        raise HTTPException(429 if e.http_status == 429 else 502, "Spotify n’a pas pu créer la playlist.")
    return {"url": (playlist.get("external_urls") or {}).get("spotify") or "", "added": len(uris)}
