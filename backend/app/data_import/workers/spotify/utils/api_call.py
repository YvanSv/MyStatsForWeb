import asyncio
import inspect
from time import monotonic
from typing import Any, Callable

from app.analytics.api_calls import queue_enter, queue_leave, queue_start, record_queue_wait

_execution_lock = asyncio.Lock()
_last_started_at: float | None = None
MIN_CALL_INTERVAL = 2.25


def _call_sync(func: Callable, args: tuple, kwargs: dict) -> Any:
    global _last_started_at
    _last_started_at = monotonic()
    return func(*args, **kwargs)


def _finish(entry: int, task: str, requested: float, started: float | None) -> None:
    """Sort l'appel de la file et note son attente (demande -> départ) et sa durée, s'il a bien démarré."""
    queue_leave(entry)
    if started is not None:
        record_queue_wait(task, (started - requested) * 1000, (monotonic() - started) * 1000)


async def run_spotify_task(func: Callable, *args, **kwargs) -> Any:
    """Espace les départs et sérialise les appels Spotify dans ce processus."""
    global _last_started_at
    task = getattr(func, "__name__", "call")
    entry = queue_enter("spotify", task)
    requested = monotonic()
    started: float | None = None
    lock = _execution_lock
    try:
        await lock.acquire()
    except BaseException:
        queue_leave(entry)
        raise
    release_on_exit = True
    try:
        if _last_started_at is not None:
            wait_time = MIN_CALL_INTERVAL - (monotonic() - _last_started_at)
            if wait_time > 0:
                await asyncio.sleep(wait_time)
        started = monotonic()
        queue_start(entry)
        if inspect.iscoroutinefunction(func):
            _last_started_at = monotonic()
            return await func(*args, **kwargs)

        running = asyncio.create_task(asyncio.to_thread(_call_sync, func, args, kwargs))
        try:
            return await asyncio.shield(running)
        except asyncio.CancelledError:
            # L'annulation du demandeur ne peut pas interrompre le client Spotify synchrone.
            def release_after_completion(done: asyncio.Task):
                lock.release()
                _finish(entry, task, requested, started)
                if not done.cancelled():
                    done.exception()

            release_on_exit = False
            running.add_done_callback(release_after_completion)
            raise
    finally:
        if release_on_exit:
            lock.release()
            _finish(entry, task, requested, started)
