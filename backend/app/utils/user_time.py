"""
Fuseau horaire de l'utilisateur : les écoutes sont stockées en UTC (sans fuseau), mais les journées, semaines, mois
et heures se découpent dans le fuseau du navigateur.

Le frontend envoie son fuseau IANA (ex. « Europe/Paris ») dans l'en-tête X-Timezone ; un middleware le pose dans
`request_timezone` pour la durée de la requête. Sans en-tête (ou fuseau inconnu), on reste en UTC.

- `local_ts(col)` : expression SQL de l'heure locale d'une colonne UTC (PostgreSQL : AT TIME ZONE, changements
  d'heure compris ; SQLite, utilisé par les tests : fonction Python enregistrée sur chaque connexion).
- `local_date(col)` : jour local d'une colonne UTC.
- `local_now()` / `local_today()` : maintenant et aujourd'hui pour l'utilisateur.
- `local_to_utc(dt)` / `day_start_utc(d)` / `day_bounds(start, end)` : bornes locales converties en UTC pour filtrer.
"""
import re
import sqlite3
from contextvars import ContextVar
from datetime import date, datetime, time, timedelta, timezone
from functools import lru_cache
from typing import Optional
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import event, func, literal_column
from sqlalchemy.engine import Engine
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.sql.functions import FunctionElement
from sqlalchemy.types import DateTime

UTC = "UTC"
ZONE_NAME = re.compile(r"^[A-Za-z0-9_+\-/]+$")
request_timezone: ContextVar[str] = ContextVar("request_timezone", default=UTC)


@lru_cache(maxsize=512)
def _zone(name: str) -> Optional[ZoneInfo]:
    try:
        return ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError):
        return None


def valid_timezone(name: Optional[str]) -> str:
    """Le fuseau demandé s'il existe (IANA), sinon UTC. Le nom est écrit tel quel dans le SQL : caractères sûrs seulement."""
    if not name or len(name) > 64 or not ZONE_NAME.match(name) or _zone(name) is None:
        return UTC
    return name


def user_timezone() -> str:
    return request_timezone.get()


def user_zone() -> ZoneInfo:
    return _zone(user_timezone()) or ZoneInfo(UTC)


def local_now() -> datetime:
    """Maintenant, en heure locale sans fuseau (comparable aux dates locales calculées en SQL)."""
    return datetime.now(user_zone()).replace(tzinfo=None)


def local_today() -> date:
    return local_now().date()


def local_to_utc(value: datetime) -> datetime:
    """Heure locale sans fuseau -> UTC sans fuseau (format des colonnes)."""
    return value.replace(tzinfo=user_zone()).astimezone(timezone.utc).replace(tzinfo=None)


def utc_to_local(value: datetime) -> datetime:
    """UTC sans fuseau -> heure locale sans fuseau."""
    return value.replace(tzinfo=timezone.utc).astimezone(user_zone()).replace(tzinfo=None)


def day_start_utc(day: date) -> datetime:
    """Début du jour local `day`, en UTC."""
    return local_to_utc(datetime.combine(day, time.min))


def day_bounds_utc(start: date, end: date) -> tuple[datetime, datetime]:
    """[début du jour local `start`, début du lendemain local de `end`[, en UTC."""
    return day_start_utc(start), day_start_utc(end + timedelta(days=1))


class _ToLocal(FunctionElement):
    """Heure locale (sans fuseau) d'un horodatage UTC sans fuseau."""
    type = DateTime()
    inherit_cache = True
    name = "to_local"


@compiles(_ToLocal)
def _to_local_default(element, compiler, **kw):
    column, zone = list(element.clauses)
    # timezone('UTC', ts) : l'horodatage est lu comme de l'UTC ; timezone(zone, ...) : heure locale sans fuseau
    return f"timezone({compiler.process(zone, **kw)}, timezone('UTC', {compiler.process(column, **kw)}))"


@compiles(_ToLocal, "sqlite")
def _to_local_sqlite(element, compiler, **kw):
    column, zone = list(element.clauses)
    return f"to_local({compiler.process(column, **kw)}, {compiler.process(zone, **kw)})"


def local_ts(column):
    """Expression SQL : `column` (UTC) en heure locale de l'utilisateur. Inchangée en UTC."""
    zone = user_timezone()
    if zone == UTC:
        return column
    # Fuseau écrit en littéral (validé par valid_timezone) : la même expression dans SELECT et GROUP BY reste
    # identique pour PostgreSQL, ce qui n'est pas le cas avec un paramètre lié par occurrence
    return _ToLocal(column, literal_column(f"'{valid_timezone(zone)}'"))


def local_date(column):
    """Expression SQL : jour local de `column`."""
    return func.date(local_ts(column))


def _sqlite_to_local(value, zone):
    if value is None:
        return None
    try:
        parsed = datetime.fromisoformat(str(value))
        local = parsed.replace(tzinfo=timezone.utc).astimezone(_zone(zone) or timezone.utc)
        return local.replace(tzinfo=None).isoformat(sep=" ")
    except ValueError:
        return value


@event.listens_for(Engine, "connect")
def _register_sqlite_functions(dbapi_connection, _record):
    if isinstance(dbapi_connection, sqlite3.Connection):
        dbapi_connection.create_function("to_local", 2, _sqlite_to_local, deterministic=True)
