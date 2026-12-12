import asyncio
from unittest.mock import AsyncMock
from uuid import uuid4

from app.utils import progress_manager as progress


def socket_for(user):
    ws = AsyncMock()
    ws.headers = {}
    ws.cookies = {"session_id": user.session_id}
    ws.receive.return_value = {"type": "websocket.disconnect"}
    return ws


def test_fast_upload_after_previous_completion(engine, make_user, monkeypatch):
    monkeypatch.setattr(progress, "engine", engine)
    user = make_user(session_id="rapid")
    progress.set_progress(user.id, 100)
    ws = socket_for(user)

    async def receive():
        if ws.receive.await_count > 1:
            return {"type": "websocket.disconnect"}
        progress.set_progress(user.id, 5)
        progress.set_progress(user.id, 100)
        return {"type": "websocket.receive"}

    ws.receive.side_effect = receive
    asyncio.run(progress.websocket_progress(ws, user.id))
    ws.send_json.assert_awaited_once_with({"percentage": 100})


def test_transfer_isolated_and_replayed_on_reconnect(client, engine, make_user, monkeypatch):
    monkeypatch.setattr(progress, "engine", engine)
    user = make_user(session_id="tabs")
    first, second = uuid4(), uuid4()
    progress.set_progress(user.id, 40, first)
    client.cookies.set("session_id", user.session_id)
    response = client.post("/import/spotify", params={"transfer_id": str(second)},
                           files={"files": ("bad.json", b"{", "application/json")})
    assert response.status_code == 400
    assert progress.get_progress(user.id, first) == 40
    assert progress.get_progress(user.id, second) == 100

    for transfer, expected in ((first, 40), (second, 100)):
        ws = socket_for(user)
        asyncio.run(progress.websocket_progress(ws, user.id, transfer))
        ws.send_json.assert_awaited_once_with({"percentage": expected})
