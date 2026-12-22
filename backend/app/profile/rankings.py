"""Classements complets (titres, albums, artistes) d'un profil, consultables par ses visiteurs.

Ce sont les endpoints de /data/my/{tracks,albums,artists} (filtres, tri, pagination, métadonnées),
mais l'utilisateur vient du slug du profil au lieu de la session ; l'accès suit la permission
« favorites », comme les « 50 meilleurs » du profil.
"""
import functools
import inspect
from typing import Callable, List, Optional

from fastapi import APIRouter, Cookie, Depends, HTTPException
from sqlmodel import Session

from app.auth.utils.auth_utils import get_current_user_id
from app.data.my import albums, artists, tracks
from app.database import get_session
from app.response_message import (
    AlbumMetadataResponse, AlbumStatsResponse, ArtistMetadataResponse, ArtistStatsResponse,
    TrackMetadataResponse, TrackStatsResponse,
)
from app.utils.profile_defaults import profile_permissions
from app.utils.user_lookup import get_user_by_slug_or_404
from .profile_data import get_optional_user

router = APIRouter()


def profile_ranking_user_id(slug: str, session: Session = Depends(get_session), session_id: Optional[str] = Cookie(None)) -> int:
    """Id du propriétaire du profil, si le visiteur a le droit de voir ses classements."""
    target = get_user_by_slug_or_404(session, slug, detail="Profil introuvable")
    visitor = get_optional_user(session_id, session)
    if visitor is not None and visitor.id == target.id: return target.id
    permissions = profile_permissions(target)
    if not permissions.get("profile", True): raise HTTPException(status_code=403, detail="Profil privé")
    if not permissions.get("favorites", True): raise HTTPException(status_code=403, detail="Classements privés")
    return target.id


def for_profile(endpoint: Callable) -> Callable:
    """Le même endpoint, l'utilisateur courant étant remplacé par le propriétaire du profil."""
    signature = inspect.signature(endpoint)
    parameters = [
        p.replace(default=Depends(profile_ranking_user_id))
        if getattr(p.default, "dependency", None) is get_current_user_id else p
        for p in signature.parameters.values()
    ]
    if parameters == list(signature.parameters.values()):
        raise ValueError(f"{endpoint.__name__} ne dépend pas de l'utilisateur courant")

    @functools.wraps(endpoint)
    def wrapper(**kwargs): return endpoint(**kwargs)
    wrapper.__signature__ = signature.replace(parameters=parameters)
    return wrapper


for entity, items_fn, metadata_fn, items_model, metadata_model in (
    ("tracks", tracks.get_user_musics, tracks.get_user_tracks_metadata, TrackStatsResponse, TrackMetadataResponse),
    ("albums", albums.get_user_albums, albums.get_user_albums_metadata, AlbumStatsResponse, AlbumMetadataResponse),
    ("artists", artists.get_artists, artists.get_artists_meta, ArtistStatsResponse, ArtistMetadataResponse),
):
    router.add_api_route(f"/{{slug}}/rankings/{entity}", for_profile(items_fn), methods=["GET"],
                         response_model=List[items_model], summary=f"Classement des {entity} d'un profil")
    router.add_api_route(f"/{{slug}}/rankings/{entity}/metadata", for_profile(metadata_fn), methods=["GET"],
                         response_model=metadata_model, summary=f"Bornes des filtres du classement des {entity} d'un profil")
