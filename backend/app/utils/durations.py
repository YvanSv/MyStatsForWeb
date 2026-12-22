"""Correction automatique des écoutes qui dépassent de peu la durée de leur titre.

Les exports Spotify arrondissent ms_played : une écoute complète peut dépasser la durée du titre de
quelques millisecondes (jusqu'à environ 1 s). Ces dépassements sont ramenés à la durée du titre ;
au-delà de la tolérance, l'écoute reste telle quelle et apparaît dans la page admin des conflits.
Une durée de 0 signifie « inconnue de Spotify » (voir SpotifyWorker) : ces titres ne sont jamais touchés.
"""
from typing import Iterable, Optional

from sqlalchemy import select, update

from app.models import Track, TrackHistory

OVERSHOOT_TOLERANCE_MS = 2000
# Borne le nombre de paramètres d'une requête IN (psycopg en accepte 65 535)
_CHUNK = 5000


def _track_duration():
    return select(Track.duration_ms).where(Track.id == TrackHistory.track_id).scalar_subquery()


def cap_small_overshoots(db, track_ids: Optional[Iterable[int]] = None) -> int:
    """
    Ramène à la durée du titre les écoutes qui la dépassent d'au plus OVERSHOOT_TOLERANCE_MS.
    Sans `track_ids`, traite toute la base. Ne valide pas la transaction ; renvoie le nombre d'écoutes corrigées.
    """
    duration = _track_duration()
    base = (update(TrackHistory)
            .where(duration > 0, TrackHistory.ms_played > duration,
                   TrackHistory.ms_played <= duration + OVERSHOOT_TOLERANCE_MS)
            .values(ms_played=duration)
            .execution_options(synchronize_session=False))
    if track_ids is None:
        return db.execute(base).rowcount or 0
    ids = sorted({track_id for track_id in track_ids if track_id is not None})
    return sum(db.execute(base.where(TrackHistory.track_id.in_(ids[i:i + _CHUNK]))).rowcount or 0
               for i in range(0, len(ids), _CHUNK))
