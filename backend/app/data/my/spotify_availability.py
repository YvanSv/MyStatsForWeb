"""Ce que l'utilisateur peut encore écouter : morceaux toutes versions confondues, titres retirés de Spotify.

Partagé par les playlists intelligentes et les souvenirs de l'accueil.
"""
import logging

from sqlalchemy import func
from sqlmodel import select

from app.data_import.workers.spotify.utils.api_call import run_spotify_task
from app.data_import.workers.spotify.utils.spotify_api import get_spotify_users_client
from app.data_import.workers.spotify.utils.spotify_token import get_valid_access_token
from app.models import Artist, MusicProvider, Track, TrackHistory, TrackMapping, User

# Lot maximal de l'endpoint Spotify « plusieurs titres »
SPOTIFY_TRACKS_CHUNK = 50

logger = logging.getLogger(__name__)


def song_key(title, artist):
    """Identité d'un morceau, toutes versions confondues (réédition, autre ISRC) : nom et artiste en minuscules,
    espaces et apostrophes unifiés."""
    def norm(value):
        return " ".join((value or "").replace("’", "'").casefold().split())
    return norm(title), norm(artist)


def songs_played_since(db, user_id, start):
    """Morceaux (au sens de song_key) écoutés par l'utilisateur depuis `start`, quelle que soit leur version."""
    rows = db.exec(select(Track.title, Artist.name).distinct()
                   .select_from(TrackHistory).join(Track, Track.id == TrackHistory.track_id)
                   .outerjoin(Artist, Artist.id == Track.artist_id)
                   .where(TrackHistory.user_id == user_id, TrackHistory.played_at >= start)).all()
    return {song_key(title, artist) for title, artist in rows}


def spotify_ids(track_ids=None):
    """Un identifiant Spotify par titre (le plus petit s'il y en a plusieurs après fusion)."""
    query = (select(TrackMapping.track_id, func.min(TrackMapping.provider_id).label("spotify_id"))
             .where(TrackMapping.provider == MusicProvider.SPOTIFY))
    if track_ids is not None:
        query = query.where(TrackMapping.track_id.in_(track_ids))
    return query.group_by(TrackMapping.track_id)


def listens_only_on_spotify(db, user_id):
    """Vrai si toutes les écoutes importées viennent de Spotify : un titre retiré de Spotify lui est alors perdu.
    Avec une autre source (Apple Music…), il peut encore l'écouter ailleurs."""
    other = db.exec(select(TrackHistory.id).where(TrackHistory.user_id == user_id,
                                                  TrackHistory.provider != MusicProvider.SPOTIFY).limit(1)).first()
    return other is None


async def unplayable_spotify_ids(user_id, db, ids):
    """
    Identifiants Spotify que le compte de l'utilisateur ne peut plus lire (titre retiré ou indisponible dans son pays).
    Sans compte lié, ou si Spotify ne répond pas, rien n'est écarté : la page reste disponible.
    """
    ids = [i for i in dict.fromkeys(ids) if i]
    user = db.get(User, user_id)
    if not user or not ids:
        return set()
    try:
        sp = get_spotify_users_client(await get_valid_access_token(user, db))
        unplayable = set()
        for start in range(0, len(ids), SPOTIFY_TRACKS_CHUNK):
            chunk = ids[start:start + SPOTIFY_TRACKS_CHUNK]
            # market=from_token : Spotify renvoie is_playable pour le pays du compte
            found = (await run_spotify_task(sp.tracks, chunk, market="from_token")).get("tracks") or []
            for spotify_id, track in zip(chunk, found):
                if track is None or track.get("is_playable") is False:
                    unplayable.add(spotify_id)
        return unplayable
    except Exception as e:  # compte non lié, jeton expiré, quota… : on garde tous les titres
        logger.info("Disponibilité Spotify non vérifiée : %s", e)
        return set()
