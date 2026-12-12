from typing import Literal

from pydantic import BaseModel
from sqlalchemy import and_, case, func
from sqlmodel import Session, select

from app.models import Artist, ArtistMapping, MusicProvider, Track, TrackHistory, TrackMapping
from .workers.spotify.SpotifyWorker import EnrichmentError, spotify_worker
from .workers.spotify.utils.spotify_status import spotify_status


class MetadataCounts(BaseModel):
    available: int = 0
    pending: int = 0
    unavailable: int = 0


class SpotifyEnrichmentResponse(BaseModel):
    state: Literal["complete", "running", "rate_limited", "blocked", "pending"]
    error: EnrichmentError | None = None
    retry_after_seconds: int = 0
    tracks: MetadataCounts
    artist_images: MetadataCounts


def get_enrichment_status(db: Session, user_id: int) -> SpotifyEnrichmentResponse:
    # Le worker est partagé. Les compteurs, eux, concernent seulement l'historique Spotify du compte.
    user_tracks = (
        select(TrackHistory.track_id)
        .where(TrackHistory.user_id == user_id, TrackHistory.provider == MusicProvider.SPOTIFY)
        .distinct()
        .subquery()
    )
    track_can_be_enriched = (
        select(TrackMapping.track_id)
        .where(TrackMapping.track_id == Track.id, TrackMapping.provider == MusicProvider.SPOTIFY)
        .exists()
    )
    track_state = case(
        (and_(Track.duration_ms.is_(None), track_can_be_enriched), "pending"),
        (and_(Track.duration_ms > 0, Track.artist_id.is_not(None), Track.album_id.is_not(None)), "available"),
        else_="unavailable",
    )
    tracks = MetadataCounts(**dict(db.exec(
        select(track_state, func.count())
        .select_from(Track)
        .join(user_tracks, user_tracks.c.track_id == Track.id)
        .group_by(track_state)
    ).all()))

    user_artists = (
        select(Track.artist_id)
        .join(user_tracks, user_tracks.c.track_id == Track.id)
        .where(Track.artist_id.is_not(None))
        .distinct()
        .subquery()
    )
    artist_can_be_enriched = (
        select(ArtistMapping.artist_id)
        .where(
            ArtistMapping.artist_id == Artist.id,
            ArtistMapping.provider == MusicProvider.SPOTIFY,
            ArtistMapping.provider_id.not_like("name_%"),
        )
        .exists()
    )
    image_state = case(
        (and_(Artist.image_url.is_(None), artist_can_be_enriched), "pending"),
        (Artist.image_url.not_in(["", "none"]), "available"),
        else_="unavailable",
    )
    artist_images = MetadataCounts(**dict(db.exec(
        select(image_state, func.count())
        .select_from(Artist)
        .join(user_artists, user_artists.c.artist_id == Artist.id)
        .group_by(image_state)
    ).all()))

    counts = {"tracks": tracks, "artist_images": artist_images}
    if not (tracks.pending or artist_images.pending):
        return SpotifyEnrichmentResponse(state="complete", **counts)

    if spotify_worker.is_running:
        status = spotify_status.get_status()
        if status["is_rate_limited"]:
            return SpotifyEnrichmentResponse(
                state="rate_limited", retry_after_seconds=max(0, status["retry_after_seconds"]), **counts
            )
        return SpotifyEnrichmentResponse(state="running", **counts)

    if spotify_worker.enrichment_error:
        return SpotifyEnrichmentResponse(state="blocked", error=spotify_worker.enrichment_error, **counts)

    return SpotifyEnrichmentResponse(state="pending", **counts)
