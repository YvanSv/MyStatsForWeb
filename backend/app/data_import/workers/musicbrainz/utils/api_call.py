import asyncio
import inspect
import time
from typing import Any, Callable

from app.analytics.api_calls import queue_enter, queue_leave, queue_start

_execution_lock = asyncio.Lock()
_time_last_api_call = 0.0 # Stocke le timestamp de la fin du dernier appel

async def run_musicbrainz_task(func: Callable, *args, **kwargs) -> Any:
    """
    Exécute 'func' de manière unique. Si un autre thread appelle cette
    fonction, il attendra que le précédent ait terminé.
    """
    entry = queue_enter("musicbrainz", getattr(func, "__name__", "call"))
    try:
        # Le 'with' s'occupe de verrouiller (acquire) et déverrouiller (release)
        # même si la fonction 'func' plante (exception)
        async with _execution_lock:
            queue_start(entry)
            return await _run_locked(func, *args, **kwargs)
    finally:
        queue_leave(entry)


async def _run_locked(func: Callable, *args, **kwargs) -> Any:
    """Appel sous verrou, suivi d'un espacement de 1,8 s avant le suivant."""
    global _time_last_api_call
    func_name = getattr(func, '__name__', str(func))
    print(f"🔒 Verrou acquis. Exécution de {func_name}...")
    try:
        if inspect.iscoroutinefunction(func): result = await func(*args, **kwargs)
        else: result = func(*args, **kwargs)
        time_now = time.time()
        wait_time = max(0, 1.8 - (time_now - _time_last_api_call))
        if wait_time > 0: await asyncio.sleep(wait_time)
        _time_last_api_call = time_now
        print("🔓 Tâche terminée, verrou libéré.")
        return result
    except Exception as e:
        print(f"⚠️ [Lock] Erreur dans {func_name}: {e}")
        raise e
    finally: print(f"🔓 [Lock] Libéré : {func_name}")