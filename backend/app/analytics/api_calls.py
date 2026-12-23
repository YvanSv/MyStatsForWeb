"""
Compteur des appels aux API externes (Spotify, MusicBrainz, Cover Art Archive, Soundcharts), par minute et par
utilisateur, pour le dashboard admin.

Chaque requête HTTP sortante passe par `record_http_call` (crochet de session requests pour spotipy, appel explicite
après les requêtes httpx). Les compteurs s'accumulent en mémoire puis sont écrits en base (ApiCallStat) par
`flush`, appelé chaque minute par la boucle du lifespan et avant chaque lecture du dashboard.

L'utilisateur est celui de la requête qui a déclenché l'appel : un middleware pose son cookie de session dans un
ContextVar, hérité par les tâches et threads lancés pendant la requête ; la session est traduite en id utilisateur
à l'écriture. Les appels des workers lancés au démarrage restent sans utilisateur (« système »).
"""
import asyncio
import itertools
import logging
import re
import threading
from collections import defaultdict
from contextvars import ContextVar
from datetime import datetime, timedelta, timezone
from typing import Optional
from urllib.parse import urlsplit

import requests
from sqlmodel import Session, delete, select

from app.models import ApiCallStat, SpotifyQueueStat, User

logger = logging.getLogger(__name__)

# Cookie de session de la requête en cours (jamais stocké : traduit en id utilisateur à l'écriture)
current_session: ContextVar[Optional[str]] = ContextVar("api_call_session", default=None)

PROVIDERS = {
    "api.spotify.com": "spotify",
    "accounts.spotify.com": "spotify",
    "musicbrainz.org": "musicbrainz",
    "coverartarchive.org": "coverartarchive",
    "customer.api.soundcharts.com": "soundcharts",
}
RETENTION = timedelta(days=30)
FLUSH_INTERVAL = 60
# Segment d'URL qui ressemble à un identifiant (id Spotify en base62, MBID, nombre)
ID_SEGMENT = re.compile(r"^(?=.*\d)[A-Za-z0-9-]{8,}$|^\d{3,}$")

_lock = threading.Lock()
# (minute, fournisseur, endpoint, session) -> [appels, erreurs, limites de débit]
_pending: dict[tuple, list[int]] = defaultdict(lambda: [0, 0, 0])
# (minute, tâche, session) -> [tâches, attente totale ms, attente max ms, durée totale ms]
_queue_pending: dict[tuple, list[int]] = defaultdict(lambda: [0, 0, 0, 0])
_last_prune: Optional[datetime] = None


def _now():
    return datetime.now(timezone.utc).replace(tzinfo=None)


def provider_and_endpoint(url: str) -> tuple[str, str]:
    """« https://api.spotify.com/v1/tracks/4uLU6hMC?market=FR » -> (« spotify », « /v1/tracks/:id »)."""
    parts = urlsplit(str(url))
    host = (parts.hostname or "").lower()
    provider = PROVIDERS.get(host) or (host.split(".")[-2] if host.count(".") else host or "unknown")
    segments = [":id" if ID_SEGMENT.match(s) else s for s in parts.path.split("/") if s][:5]
    return provider[:20], ("/" + "/".join(segments))[:80]


def record_http_call(url: str, status: Optional[int]) -> None:
    """Compte un appel sortant ; `status` None = échec réseau. 429 (ou 503 chez MusicBrainz) = limite de débit."""
    try:
        provider, endpoint = provider_and_endpoint(url)
        minute = _now().replace(second=0, microsecond=0)
        key = (minute, provider, endpoint, current_session.get())
        rate_limited = status == 429 or (status == 503 and provider == "musicbrainz")
        with _lock:
            counts = _pending[key]
            counts[0] += 1
            if rate_limited:
                counts[2] += 1
            elif status is None or status >= 400:
                counts[1] += 1
    except Exception as e:  # le comptage ne doit jamais casser un appel
        logger.warning("Appel API non compté : %r", e)


def _requests_hook(response, *args, **kwargs):
    record_http_call(response.url, response.status_code)
    return response


def counted_requests_session() -> requests.Session:
    """Session requests dont chaque réponse est comptée (spotipy, y compris ses jetons et ses nouvelles tentatives)."""
    session = requests.Session()
    session.hooks["response"].append(_requests_hook)
    return session


def record_queue_wait(task: str, wait_ms: float, run_ms: float) -> None:
    """File Spotify : temps entre la demande et le départ réel de l'appel (verrou + espacement), et durée de l'appel."""
    try:
        minute = _now().replace(second=0, microsecond=0)
        key = (minute, str(task)[:40], current_session.get())
        with _lock:
            row = _queue_pending[key]
            row[0] += 1
            row[1] += round(wait_ms)
            row[2] = max(row[2], round(wait_ms))
            row[3] += round(run_ms)
    except Exception as e:
        logger.warning("Attente Spotify non comptée : %r", e)


# --- Files d'attente en direct (en mémoire uniquement) ---
_queue_lock = threading.Lock()
_queue_entries: dict[int, dict] = {}
_queue_ids = itertools.count(1)


def queue_enter(queue: str, task: str) -> int:
    """Inscrit un appel dans la file `queue` (spotify, musicbrainz) ; renvoie son numéro."""
    entry_id = next(_queue_ids)
    with _queue_lock:
        _queue_entries[entry_id] = {"queue": queue, "task": str(task)[:40], "session": current_session.get(),
                                    "requested_at": _now(), "started_at": None}
    return entry_id


def queue_start(entry_id: int) -> None:
    with _queue_lock:
        if entry_id in _queue_entries:
            _queue_entries[entry_id]["started_at"] = _now()


def queue_leave(entry_id: int) -> None:
    with _queue_lock:
        _queue_entries.pop(entry_id, None)


def queue_snapshot() -> list[dict]:
    """Copie des appels en attente ou en cours, du plus ancien au plus récent."""
    with _queue_lock:
        return [dict(entry) for _, entry in sorted(_queue_entries.items())]


def _merge(rows: dict, users: dict, sizes: int, maxed: tuple = ()) -> dict:
    """Regroupe les compteurs par utilisateur (les sessions sont traduites en id) ; les colonnes `maxed` gardent le max."""
    merged: dict[tuple, list[int]] = defaultdict(lambda: [0] * sizes)
    for key, counts in rows.items():
        row = merged[(*key[:-1], users.get(key[-1]))]
        for i in range(sizes):
            row[i] = max(row[i], counts[i]) if i in maxed else row[i] + counts[i]
    return merged


def _existing(db: Session, model, **fields):
    user_id = fields.pop("user_id")
    query = select(model).where(*(getattr(model, name) == value for name, value in fields.items()),
                                model.user_id == user_id if user_id is not None else model.user_id.is_(None))
    return db.exec(query).first() or model(user_id=user_id, **fields)


def flush(db: Session) -> None:
    """Écrit les compteurs en attente (ajoutés aux lignes de la même minute) et purge au-delà de 30 jours."""
    global _last_prune
    with _lock:
        calls, queue = dict(_pending), dict(_queue_pending)
        _pending.clear()
        _queue_pending.clear()
    if not calls and not queue:
        return
    try:
        sessions = {key[-1] for key in (*calls, *queue) if key[-1]}
        users = dict(db.exec(select(User.session_id, User.id).where(User.session_id.in_(sessions))).all()) if sessions else {}
        for (minute, provider, endpoint, user_id), (n, errors, limited) in _merge(calls, users, 3).items():
            stat = _existing(db, ApiCallStat, minute=minute, provider=provider, endpoint=endpoint, user_id=user_id)
            stat.calls += n
            stat.errors += errors
            stat.rate_limited += limited
            db.add(stat)
        for (minute, task, user_id), (n, wait, longest, run) in _merge(queue, users, 4, maxed=(2,)).items():
            stat = _existing(db, SpotifyQueueStat, minute=minute, task=task, user_id=user_id)
            stat.tasks += n
            stat.wait_ms += wait
            stat.max_wait_ms = max(stat.max_wait_ms, longest)
            stat.run_ms += run
            db.add(stat)
        now = _now()
        if _last_prune is None or now - _last_prune > timedelta(hours=1):
            db.exec(delete(ApiCallStat).where(ApiCallStat.minute < now - RETENTION))
            db.exec(delete(SpotifyQueueStat).where(SpotifyQueueStat.minute < now - RETENTION))
            _last_prune = now
        db.commit()
    except Exception as e:
        db.rollback()
        logger.warning("Compteurs d'appels API non écrits : %r", e)
        with _lock:  # on les garde pour la prochaine écriture
            for key, counts in calls.items():
                for i in range(3):
                    _pending[key][i] += counts[i]
            for key, counts in queue.items():
                row = _queue_pending[key]
                row[0] += counts[0]; row[1] += counts[1]; row[2] = max(row[2], counts[2]); row[3] += counts[3]


def _flush_with(session_factory) -> None:
    with session_factory() as db:
        flush(db)


async def flush_loop(session_factory) -> None:
    """Boucle du lifespan : écrit les compteurs chaque minute."""
    while True:
        await asyncio.sleep(FLUSH_INTERVAL)
        try:
            await asyncio.to_thread(_flush_with, session_factory)
        except Exception as e:
            logger.warning("Boucle des compteurs d'appels API : %r", e)


def reset() -> None:
    """Tests : vide les compteurs en mémoire."""
    global _last_prune
    with _lock:
        _pending.clear()
        _queue_pending.clear()
    with _queue_lock:
        _queue_entries.clear()
    _last_prune = None
