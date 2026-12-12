import hashlib
import json

from fastapi.encoders import jsonable_encoder
from fastapi_cache.decorator import cache


def _key_builder(func, namespace, *, request, response, args, kwargs):
    filters = {name: value for name, value in kwargs.items() if name != "db"}
    identity = [func.__module__, func.__qualname__, jsonable_encoder(filters)]
    digest = hashlib.sha256(json.dumps(identity, sort_keys=True).encode()).hexdigest()
    return f"{namespace}:{digest}"


def public_cache(*, expire: int):
    """Cache des agrégats publics, indépendant de la session SQL de la requête."""
    return cache(expire=expire, key_builder=_key_builder)
