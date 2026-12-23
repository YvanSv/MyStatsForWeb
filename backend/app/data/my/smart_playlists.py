"""Playlists générées depuis l'historique, créées ensuite sur Spotify.

- rediscover : titres sans aucune écoute depuis 6 mois, classés par rating ;
- discoveries : titres découverts il y a moins de 3 mois et écoutés au moins 3 fois, classés par rating ;
- timeless : titres écoutés pendant au moins 12 mois différents, dont au moins une fois depuis 12 mois,
  classés par nombre de mois différents puis par rating ;
- year_ago : titres écoutés au moins 2 fois le même mois l'an dernier, classés par rating calculé sur ce
  mois seulement (la playlist change chaque mois) ;
- gems : titres des 20 artistes les mieux notés, hors top 5 de chaque artiste, écoutés 2 à 8 fois et
  presque toujours jusqu'au bout (au moins 90 % de leur durée en moyenne), 3 titres au plus par artiste,
  classés par taux d'écoute complète puis par rating.

Pour toutes : un même morceau n'apparaît qu'une fois, même s'il existe en plusieurs versions (réédition, autre
ISRC, donc autre titre en base) — on le reconnaît à son nom et à celui de son artiste. Pour rediscover, une écoute
récente de n'importe quelle version suffit à l'écarter. Les titres que Spotify ne peut plus lire (retirés,
indisponibles dans le pays du compte) sont retirés quand le compte Spotify est lié.
"""
import logging
from datetime import date, datetime, time, timezone
from enum import Enum
from typing import Annotated

import spotipy
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import Float, cast, distinct, extract, func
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
SPOTIFY_ADD_CHUNK = 100

REDISCOVER_MONTHS = 6
DISCOVERY_MONTHS = 3
DISCOVERY_MIN_PLAYS = 3
TIMELESS_MIN_MONTHS = 12
TIMELESS_RECENT_MONTHS = 12
YEAR_AGO_MIN_PLAYS = 2
GEMS_ARTISTS = 20
GEMS_SKIP_TOP = 5
GEMS_MIN_PLAYS = 2
GEMS_MAX_PLAYS = 8
# Part moyenne du titre écoutée : un titre souvent zappé n'est pas une pépite
GEMS_MIN_COMPLETION = 0.9
GEMS_PER_ARTIST = 3
# Lot maximal de l'endpoint Spotify « plusieurs titres »
SPOTIFY_TRACKS_CHUNK = 50

logger = logging.getLogger(__name__)


class PlaylistKind(str, Enum):
    rediscover = "rediscover"
    discoveries = "discoveries"
    timeless = "timeless"
    year_ago = "year_ago"
    gems = "gems"


def _spotify_ids(track_ids=None):
    """Un identifiant Spotify par titre (le plus petit s'il y en a plusieurs après fusion)."""
    query = (select(TrackMapping.track_id, func.min(TrackMapping.provider_id).label("spotify_id"))
             .where(TrackMapping.provider == MusicProvider.SPOTIFY))
    if track_ids is not None:
        query = query.where(TrackMapping.track_id.in_(track_ids))
    return query.group_by(TrackMapping.track_id)


def _gems(user_id, f_track, f_artist, rating, plays, months):
    """
    Titres « pépites » : on classe les artistes, puis les titres de chaque artiste retenu (le top 5 est écarté
    sur tous ses titres écoutés), puis on garde, parmi les titres réécoutés jusqu'au bout et connus de Spotify,
    les 3 meilleurs de chaque artiste. Un titre sans durée connue est écarté : son taux d'écoute est inconnu.
    """
    history = (select().select_from(TrackHistory).join(Track, Track.id == TrackHistory.track_id)
               .where(TrackHistory.user_id == user_id))
    top_artists = (history.add_columns(Track.artist_id.label("artist_id"), f_artist.label("artist_rating"))
                   .where(Track.artist_id.is_not(None)).group_by(Track.artist_id)
                   .order_by(f_artist.desc(), Track.artist_id).limit(GEMS_ARTISTS).subquery())
    rank_in_artist = func.row_number().over(partition_by=Track.artist_id, order_by=(f_track.desc(), Track.id))
    completion = (cast(func.sum(TrackHistory.ms_played), Float)
                  / func.nullif(cast(func.sum(Track.duration_ms), Float), 0)).label("completion")
    ranked = (history.add_columns(Track.id.label("id"), Track.artist_id.label("artist_id"), rating, plays, months,
                                  completion, rank_in_artist.label("rank_in_artist"))
              .join(top_artists, top_artists.c.artist_id == Track.artist_id)
              .group_by(Track.id, Track.artist_id).subquery())
    spotify = _spotify_ids().subquery()
    pick = func.row_number().over(partition_by=ranked.c.artist_id,
                                  order_by=(ranked.c.completion.desc(), ranked.c.rating.desc(), ranked.c.id))
    candidates = (select(ranked.c.id, ranked.c.rating, ranked.c.plays, ranked.c.months, ranked.c.completion,
                         pick.label("pick"))
                  .select_from(ranked).join(spotify, spotify.c.track_id == ranked.c.id)
                  .where(ranked.c.rank_in_artist > GEMS_SKIP_TOP,
                         ranked.c.plays.between(GEMS_MIN_PLAYS, GEMS_MAX_PLAYS),
                         ranked.c.completion >= GEMS_MIN_COMPLETION)
                  .subquery())
    return (select(candidates.c.id, candidates.c.rating, candidates.c.plays, candidates.c.months,
                   candidates.c.completion).where(candidates.c.pick <= GEMS_PER_ARTIST))


def song_key(title, artist):
    """Identité d'un morceau, toutes versions confondues : nom et artiste en minuscules, espaces et apostrophes unifiés."""
    def norm(value):
        return " ".join((value or "").replace("\u2019", "'").casefold().split())
    return norm(title), norm(artist)


def _songs_played_since(db, user_id, start):
    """Morceaux (au sens de song_key) écoutés par l'utilisateur depuis `start`, quelle que soit leur version."""
    rows = db.exec(select(Track.title, Artist.name).distinct()
                   .select_from(TrackHistory).join(Track, Track.id == TrackHistory.track_id)
                   .outerjoin(Artist, Artist.id == Track.artist_id)
                   .where(TrackHistory.user_id == user_id, TrackHistory.played_at >= start)).all()
    return {song_key(title, artist) for title, artist in rows}


async def _unplayable(user_id, db, spotify_ids):
    """
    Identifiants Spotify que le compte de l'utilisateur ne peut plus lire (titre retiré ou indisponible dans son pays).
    Sans compte lié, ou si Spotify ne répond pas, rien n'est écarté : l'aperçu reste disponible.
    """
    user = db.get(User, user_id)
    if not user or not spotify_ids:
        return set()
    try:
        sp = get_spotify_users_client(await get_valid_access_token(user, db))
        unplayable = set()
        for start in range(0, len(spotify_ids), SPOTIFY_TRACKS_CHUNK):
            chunk = spotify_ids[start:start + SPOTIFY_TRACKS_CHUNK]
            # market=from_token : Spotify renvoie is_playable pour le pays du compte
            found = (await run_spotify_task(sp.tracks, chunk, market="from_token")).get("tracks") or []
            for spotify_id, track in zip(chunk, found):
                if track is None or track.get("is_playable") is False:
                    unplayable.add(spotify_id)
        return unplayable
    except Exception as e:  # compte non lié, jeton expiré, quota… : on garde tous les titres
        logger.info("Disponibilité Spotify non vérifiée pour les playlists : %s", e)
        return set()


@router.get("/playlists/{kind}")
async def smart_playlist(kind: PlaylistKind, user_id: UserId, db: Database):
    """
    Aperçu d'une playlist : CANDIDATES titres dans l'ordre, dont les PLAYLIST_SIZE premiers forment la playlist.
    Seuls les titres connus de Spotify sont proposés, puisque la playlist est créée sur Spotify.
    `cutoff` est la date qui borne le filtre (à afficher dans l'introduction) ; pour year_ago, le 1er du mois visé ;
    null pour gems, qui ne dépend pas d'une date.
    """
    today = datetime.now(timezone.utc).date()
    f_track, _, f_artist = get_formulas()
    rating = f_track.label("rating")
    plays = func.count(TrackHistory.id).label("plays")
    first = func.min(TrackHistory.played_at)
    latest = func.max(TrackHistory.played_at)
    months = func.count(distinct(extract("year", TrackHistory.played_at) * 12
                                 + extract("month", TrackHistory.played_at))).label("months")
    stats = (select(Track.id.label("id"), rating, plays, months)
             .select_from(TrackHistory).join(Track, Track.id == TrackHistory.track_id)
             .where(TrackHistory.user_id == user_id).group_by(Track.id))

    if kind is PlaylistKind.rediscover:
        cutoff = months_before(today, REDISCOVER_MONTHS)
        stats = stats.having(latest < datetime.combine(cutoff, time.min))
    elif kind is PlaylistKind.discoveries:
        cutoff = months_before(today, DISCOVERY_MONTHS)
        stats = stats.having(first >= datetime.combine(cutoff, time.min), plays >= DISCOVERY_MIN_PLAYS)
    elif kind is PlaylistKind.timeless:
        cutoff = months_before(today, TIMELESS_RECENT_MONTHS)
        stats = stats.having(latest >= datetime.combine(cutoff, time.min), months >= TIMELESS_MIN_MONTHS)
    elif kind is PlaylistKind.year_ago:
        # Filtre dans le WHERE : rating et nombre d'écoutes ne portent que sur le mois visé
        cutoff = date(today.year - 1, today.month, 1)
        month_end = date(cutoff.year + cutoff.month // 12, cutoff.month % 12 + 1, 1)
        stats = stats.where(TrackHistory.played_at >= datetime.combine(cutoff, time.min),
                            TrackHistory.played_at < datetime.combine(month_end, time.min)).having(plays >= YEAR_AGO_MIN_PLAYS)
    else:
        cutoff = None
        stats = _gems(user_id, f_track, f_artist, rating, plays, months)
    stats = stats.subquery()

    order = [stats.c.rating.desc(), stats.c.plays.desc()]
    if kind is PlaylistKind.timeless:
        order.insert(0, stats.c.months.desc())
    elif kind is PlaylistKind.gems:
        order.insert(0, stats.c.completion.desc())
    spotify = _spotify_ids().subquery()
    # Marge : les doublons de versions et les titres illisibles sont retirés après la requête
    query = (select(stats.c.id, stats.c.rating, stats.c.plays, stats.c.months, Track.title, Artist.name, Album.image_url,
                    spotify.c.spotify_id)
             .select_from(stats).join(Track, Track.id == stats.c.id)
             .join(spotify, spotify.c.track_id == stats.c.id)
             .outerjoin(Artist, Artist.id == Track.artist_id).outerjoin(Album, Album.id == Track.album_id)
             .order_by(*order, stats.c.id).limit(CANDIDATES * 3))

    # Déjà réécouté depuis la date limite, sous une autre version : rien à redécouvrir
    seen = _songs_played_since(db, user_id, datetime.combine(cutoff, time.min)) if kind is PlaylistKind.rediscover else set()
    rows = []
    for row in db.exec(query).all():
        key = song_key(row[4], row[5])
        if key not in seen:
            seen.add(key)  # une seule version par morceau : la mieux classée
            rows.append(row)
    rows = rows[:CANDIDATES * 2]
    unplayable = await _unplayable(user_id, db, [row[7] for row in rows])
    rows = [row for row in rows if row[7] not in unplayable][:CANDIDATES]
    return {
        "kind": kind,
        "size": PLAYLIST_SIZE,
        "cutoff": cutoff,
        "tracks": [{"id": track_id, "name": title, "artist": artist, "cover": cover, "plays": count,
                    "months": month_count, "rating": round(float(score or 0), 2)}
                   for track_id, score, count, month_count, title, artist, cover, _ in rows],
    }


class PlaylistCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    description: str = Field(default="", max_length=300)
    track_ids: list[int] = Field(min_length=1, max_length=CANDIDATES)

    @field_validator("name", "description", mode="before")
    @classmethod
    def strip(cls, value):
        return value.strip() if isinstance(value, str) else value


@router.post("/playlists")
async def create_playlist(body: PlaylistCreate, user_id: UserId, db: Database):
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
