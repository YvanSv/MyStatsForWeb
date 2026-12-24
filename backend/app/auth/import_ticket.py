"""
Ticket d'import : courte autorisation signée qui remplace le cookie de session pour les appels faits directement au backend.

Le site passe par son propre domaine (/api relayé vers le backend) pour que le cookie de session ne soit pas un cookie
tiers, bloqué par Safari sur iPhone. L'envoi des fichiers Spotify (gros, long à traiter) et le WebSocket de progression
ne passent pas par ce relais : ils vont directement au backend, qui ne voit alors pas le cookie. Le site demande donc
d'abord un ticket via le relais (avec le cookie), puis le joint à ces deux appels.
"""
import hashlib
import hmac
import os
import secrets
import time
from typing import Optional

from fastapi import APIRouter, Cookie, Depends, Header, HTTPException
from sqlalchemy import select
from sqlmodel import Session

from app.database import get_session
from app.models import User
from app.auth.utils.auth_utils import get_current_user_id

TICKET_LIFETIME = 300
# Sans variable d'environnement, une clé aléatoire par processus : un redémarrage invalide seulement les tickets en cours
_SECRET = (os.getenv("IMPORT_TICKET_SECRET") or "").encode() or secrets.token_bytes(32)

router = APIRouter(prefix="/auth")


def _signature(payload: str) -> str:
    return hmac.new(_SECRET, payload.encode(), hashlib.sha256).hexdigest()


def make_ticket(user_id: int, now: Optional[float] = None) -> str:
    payload = f"{user_id}.{int((now or time.time()) + TICKET_LIFETIME)}"
    return f"{payload}.{_signature(payload)}"


def read_ticket(ticket: Optional[str], now: Optional[float] = None) -> Optional[int]:
    """Utilisateur du ticket, ou None s'il est absent, mal formé, falsifié ou expiré."""
    try:
        user_id, expires, signature = (ticket or "").split(".")
        if not hmac.compare_digest(signature, _signature(f"{user_id}.{expires}")) or int(expires) < (now or time.time()):
            return None
        return int(user_id)
    except ValueError:
        return None


@router.get("/import-ticket", summary="Ticket d'import (5 minutes) pour les appels directs au backend")
def import_ticket(user_id: int = Depends(get_current_user_id)):
    return {"ticket": make_ticket(user_id), "expires_in": TICKET_LIFETIME}


async def get_import_user_id(session_id: Optional[str] = Cookie(None), x_import_ticket: Optional[str] = Header(None),
                             db: Session = Depends(get_session)) -> int:
    """Cookie de session (appel relayé ou en local), sinon ticket d'import dans l'en-tête X-Import-Ticket."""
    if session_id:
        user_id = db.exec(select(User.id).where(User.session_id == session_id)).scalar()
        if user_id is not None:
            return int(user_id)
    user_id = read_ticket(x_import_ticket)
    if user_id is None:
        raise HTTPException(status_code=401, detail="Non connecté")
    return user_id
