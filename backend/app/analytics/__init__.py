"""
Mesure d'audience pour le dashboard admin (KPI) : chaque utilisation du site devient un UsageEvent.

- Côté serveur, `record_event` enregistre ce qui se passe dans l'API (inscription, connexion, liaison Spotify,
  imports, création de playlist) : fiable, même si le navigateur bloque les envois.
- Côté navigateur, POST /events reçoit par lots les pages vues et l'usage des fonctionnalités.

Rien de personnel n'est stocké : les pages sont normalisées (tout segment inconnu devient :id, donc ni slug de
profil ni identifiant), les propriétés sont limitées à quelques valeurs courtes et jamais à du texte saisi.
"""
import logging
import re
from datetime import datetime, timezone
from typing import Optional, Union

from fastapi import APIRouter, Cookie, Depends, Response
from pydantic import BaseModel, Field
from sqlmodel import Session, select

from app.database import get_session
from app.models import UsageEvent, User

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/events", tags=["analytics"])

# Événements envoyés par le navigateur ; les autres noms sont ignorés
CLIENT_EVENTS = {
    "page_view",          # page affichée (path normalisé)
    "search",             # recherche dans la bibliothèque utilisée (jamais le texte tapé)
    "search_result_open", # un résultat de recherche ouvert
    "playlist_open",      # fenêtre d'une playlist intelligente ouverte (props.kind)
    "compare_apply",      # comparaison de deux périodes lancée
    "period_change",      # période changée sur une page de stats
    "language_change",    # langue changée (props.language)
    "resume_export",      # résumé exporté / partagé
    "profile_share",      # lien du profil public copié
}
# Événements enregistrés par l'API elle-même
SERVER_EVENTS = {"signup", "login", "logout", "spotify_link", "import", "import_undo", "playlist_create"}

MAX_BATCH = 30
MAX_PROPS = 5
NAME_RE = re.compile(r"^[a-z_]{1,40}$")
PROP_KEY_RE = re.compile(r"^[a-z_]{1,30}$")
VISITOR_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")

# Segments d'URL du site gardés tels quels ; tout autre segment (id, slug de profil…) devient :id
KNOWN_SEGMENTS = {
    "my", "all", "tracks", "albums", "artists", "journal", "compare", "profile", "dashboard", "edit", "resume",
    "help", "faq", "about", "account", "import", "settings", "auth", "admin", "conflits", "create-requests",
    "merge-requests", "kpi", "ranking", "rankings", "legal", "privacy",
}


def normalize_path(path: Optional[str]) -> Optional[str]:
    """Page sans requête ni fragment, chaque segment inconnu remplacé par :id (« /profile/yvan » -> « /profile/:id »)."""
    if not path:
        return None
    path = path.split("?", 1)[0].split("#", 1)[0]
    segments = [s for s in path.split("/") if s][:6]
    return ("/" + "/".join(s if s.lower() in KNOWN_SEGMENTS else ":id" for s in segments))[:120]


def clean_props(props) -> Optional[dict]:
    """Quelques propriétés courtes (texte tronqué, nombres, booléens) ; le reste est écarté."""
    if not isinstance(props, dict):
        return None
    cleaned = {}
    for key, value in list(props.items())[:MAX_PROPS]:
        if not isinstance(key, str) or not PROP_KEY_RE.match(key):
            continue
        if isinstance(value, bool) or isinstance(value, (int, float)):
            cleaned[key] = value
        elif isinstance(value, str):
            cleaned[key] = value[:40]
    return cleaned or None


def _now():
    return datetime.now(timezone.utc).replace(tzinfo=None)


def record_event(db: Session, name: str, user_id: Optional[int] = None, props: Optional[dict] = None,
                 path: Optional[str] = None) -> None:
    """Enregistre un événement côté serveur, à appeler après le commit de l'action : un échec ici ne la casse jamais."""
    try:
        db.add(UsageEvent(name=name, user_id=user_id, props=clean_props(props), path=normalize_path(path),
                          created_at=_now()))
        db.commit()
    except Exception as e:  # la mesure ne doit jamais faire échouer une action de l'utilisateur
        db.rollback()
        logger.warning("Événement %s non enregistré : %r", name, e)


class ClientEvent(BaseModel):
    name: str = Field(max_length=40)
    path: Optional[str] = Field(default=None, max_length=500)
    props: Optional[dict[str, Union[str, int, float, bool]]] = None


class ClientEvents(BaseModel):
    visitor_id: Optional[str] = Field(default=None, max_length=36)
    events: list[ClientEvent] = Field(max_length=MAX_BATCH)


@router.post("", status_code=204)
def collect(body: ClientEvents, session_id: Optional[str] = Cookie(None), db: Session = Depends(get_session)):
    """Lot d'événements du navigateur ; l'utilisateur est reconnu par son cookie de session s'il est connecté."""
    user_id = db.exec(select(User.id).where(User.session_id == session_id)).first() if session_id else None
    visitor = body.visitor_id if body.visitor_id and VISITOR_RE.match(body.visitor_id) else None
    now = _now()
    rows = [UsageEvent(name=event.name, path=normalize_path(event.path), props=clean_props(event.props),
                       user_id=user_id, visitor_id=visitor, created_at=now)
            for event in body.events if NAME_RE.match(event.name) and event.name in CLIENT_EVENTS]
    if rows:
        db.add_all(rows)
        db.commit()
    return Response(status_code=204)
