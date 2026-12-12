import asyncio
import inspect
from time import monotonic
from typing import Any, Callable

_execution_lock = asyncio.Lock()
_last_started_at: float | None = None
MIN_CALL_INTERVAL = 2.25


def _call_sync(func: Callable, args: tuple, kwargs: dict) -> Any:
    global _last_started_at
    _last_started_at = monotonic()
    return func(*args, **kwargs)


async def run_spotify_task(func: Callable, *args, **kwargs) -> Any:
    """Espace les départs et sérialise les appels Spotify dans ce processus."""
    global _last_started_at
    lock = _execution_lock
    await lock.acquire()
    release_on_exit = True
    try:
        if _last_started_at is not None:
            wait_time = MIN_CALL_INTERVAL - (monotonic() - _last_started_at)
            if wait_time > 0:
                await asyncio.sleep(wait_time)
        if inspect.iscoroutinefunction(func):
            _last_started_at = monotonic()
            return await func(*args, **kwargs)

        running = asyncio.create_task(asyncio.to_thread(_call_sync, func, args, kwargs))
        try:
            return await asyncio.shield(running)
        except asyncio.CancelledError:
            # L'annulation du demandeur ne peut pas interrompre le client Spotify synchrone.
            def release_after_completion(task: asyncio.Task):
                lock.release()
                if not task.cancelled():
                    task.exception()

            release_on_exit = False
            running.add_done_callback(release_after_completion)
            raise
    finally:
        if release_on_exit:
            lock.release()
