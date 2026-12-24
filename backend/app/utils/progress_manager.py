from collections import OrderedDict
from itertools import count
from threading import Lock
from uuid import UUID
import asyncio
from fastapi import APIRouter, WebSocket, WebSocketDisconnect, status
from sqlmodel import Session, select
from app.database import engine
from app.models import User
from .cors import ALLOWED_ORIGINS

_MAX_TRANSFERS = 1024
_progress_store: OrderedDict[tuple[int, UUID | None], tuple[int, int]] = OrderedDict()
_lock = Lock()
_revisions = count(1)


def set_progress(user_id: int, value: int, transfer_id: UUID | None = None):
    key = (user_id, transfer_id)
    with _lock:
        _progress_store[key] = (next(_revisions), value)
        _progress_store.move_to_end(key)
        if len(_progress_store) > _MAX_TRANSFERS:
            _progress_store.popitem(last=False)


def _snapshot(user_id, transfer_id):
    with _lock:
        return _progress_store.get((user_id, transfer_id))


def get_progress(user_id: int, transfer_id: UUID | None = None) -> int:
    snapshot = _snapshot(user_id, transfer_id)
    return snapshot[1] if snapshot else 0


router = APIRouter()

@router.websocket("/ws/progress/{user_id}")
async def websocket_progress(websocket: WebSocket, user_id: int, transfer_id: UUID | None = None, ticket: str | None = None):
    # Seul le propriétaire suit sa progression : cookie de session envoyé par le navigateur, ou ticket d'import quand
    # le site passe par son relais /api (le WebSocket va directement au backend, qui ne voit alors pas le cookie)
    from app.auth.import_ticket import read_ticket
    origin = websocket.headers.get("origin")
    if origin is not None and origin not in ALLOWED_ORIGINS:
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
        return
    session_id = websocket.cookies.get("session_id")
    owner_id = None
    if session_id:
        # Session courte : la connexion à la base n'est pas gardée pendant toute la durée du WebSocket
        with Session(engine) as db:
            owner_id = db.exec(select(User.id).where(User.session_id == session_id)).first()
    if owner_id is None:
        owner_id = read_ticket(ticket)
    if owner_id is None or owner_id != user_id:
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
        return

    # Sans identifiant, ignorer l'ancien r?sultat avant que le navigateur lance le POST.
    # Avec identifiant, une reconnexion peut r?cup?rer le dernier ?tat de cet envoi.
    last_sent = _snapshot(user_id, None) if transfer_id is None else None
    await websocket.accept()
    try:
        while True:
            snapshot = _snapshot(user_id, transfer_id)
            if snapshot is not None and snapshot != last_sent:
                _, percentage = snapshot
                await websocket.send_json({"percentage": percentage})
                last_sent = snapshot
                if percentage >= 100:
                    break

            try:
                message = await asyncio.wait_for(websocket.receive(), timeout=0.5)
                if message["type"] == "websocket.disconnect":
                    break
            except asyncio.TimeoutError:
                pass
    except WebSocketDisconnect: pass
