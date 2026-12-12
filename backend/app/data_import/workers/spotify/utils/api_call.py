import asyncio
import inspect
from time import monotonic
from typing import Any, Callable

_execution_lock = asyncio.Lock()
_last_started_at: float | None = None
MIN_CALL_INTERVAL = 2.25

async def run_spotify_task(func: Callable, *args, **kwargs) -> Any:
    """Espace les départs et sérialise les appels Spotify dans ce processus."""
    global _last_started_at
    async with _execution_lock:
        if _last_started_at is not None:
            wait_time = MIN_CALL_INTERVAL - (monotonic() - _last_started_at)
            if wait_time > 0:
                await asyncio.sleep(wait_time)
        _last_started_at = monotonic()
        if inspect.iscoroutinefunction(func):
            return await func(*args, **kwargs)
        return await asyncio.to_thread(func, *args, **kwargs)
