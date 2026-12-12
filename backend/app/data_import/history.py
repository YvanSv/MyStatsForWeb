from collections.abc import Iterable
from datetime import datetime, timezone
from typing import TypeVar

from sqlalchemy import tuple_
from sqlmodel import Session, select

from app.models import MusicProvider, Track, TrackHistory, TrackMapping, User

QUERY_BATCH_SIZE = 300
T = TypeVar("T")


def _batches(values: Iterable[T]):
    unique = list(set(values))
    for offset in range(0, len(unique), QUERY_BATCH_SIZE):
        yield unique[offset:offset + QUERY_BATCH_SIZE]


def parse_played_at(value: str) -> datetime:
    """Les dates sans fuseau des anciens exports sont déjà en UTC."""
    parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if parsed.tzinfo is not None:
        parsed = parsed.astimezone(timezone.utc).replace(tzinfo=None)
    return parsed


def lock_user_history(db: Session, user_id: int) -> None:
    db.exec(select(User.id).where(User.id == user_id).with_for_update()).one()


def mapped_tracks(db: Session, provider: MusicProvider, provider_ids: Iterable[str]) -> dict[str, Track]:
    tracks = {}
    for batch in _batches(provider_ids):
        rows = db.exec(
            select(TrackMapping.provider_id, Track)
            .join(Track, TrackMapping.track_id == Track.id)
            .where(TrackMapping.provider == provider, TrackMapping.provider_id.in_(batch))
        )
        tracks.update(rows.all())
    return tracks


def existing_plays(
    db: Session,
    user_id: int,
    candidates: Iterable[tuple[datetime, int]],
    provider: MusicProvider | None = None,
) -> set[tuple[datetime, int]]:
    plays = set()
    for batch in _batches(candidates):
        query = select(TrackHistory.played_at, TrackHistory.track_id).where(
            TrackHistory.user_id == user_id,
            # Cette condition permet d'utiliser la date dans l'index utilisateur-date.
            TrackHistory.played_at.in_({played_at for played_at, _ in batch}),
            tuple_(TrackHistory.played_at, TrackHistory.track_id).in_(batch),
        )
        if provider is not None:
            query = query.where(TrackHistory.provider == provider)
        plays.update((played_at, track_id) for played_at, track_id in db.exec(query))
    return plays
