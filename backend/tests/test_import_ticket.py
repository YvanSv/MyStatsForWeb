import time

import pytest
from starlette.websockets import WebSocketDisconnect

from app.auth.import_ticket import TICKET_LIFETIME, make_ticket, read_ticket


def test_ticket_signed_and_expiring():
    now = time.time()
    ticket = make_ticket(7, now)
    assert read_ticket(ticket, now) == 7
    assert read_ticket(ticket, now + TICKET_LIFETIME + 1) is None
    user_id, expires, signature = ticket.split(".")
    assert read_ticket(f"8.{expires}.{signature}", now) is None
    assert read_ticket(f"{user_id}.{int(expires) + 999}.{signature}", now) is None
    for broken in (None, "", "abc", "1.2", "x.y.z"):
        assert read_ticket(broken, now) is None


def test_ticket_endpoint_requires_session_and_authorizes_spotify_upload(client, make_user):
    user = make_user(session_id="ticket-owner")
    assert client.get("/auth/import-ticket").status_code == 401
    client.cookies.set("session_id", "ticket-owner")
    body = client.get("/auth/import-ticket").json()
    assert read_ticket(body["ticket"]) == user.id and body["expires_in"] == TICKET_LIFETIME
    client.cookies.clear()

    # Sans cookie (appel direct hors relais), le ticket suffit ; sans rien, 401
    files = {"files": ("Streaming_History_Audio_2024.json", b"[]", "application/json")}
    assert client.post("/import/spotify", files=files).status_code == 401
    assert client.post("/import/spotify", files=files, headers={"X-Import-Ticket": "1.2.faux"}).status_code == 401
    response = client.post("/import/spotify", files=files, headers={"X-Import-Ticket": body["ticket"]})
    assert response.status_code != 401, response.text


def test_progress_websocket_accepts_a_ticket(client, make_user):
    user = make_user(session_id="ws-owner")
    other = make_user(session_id="ws-other")
    with client.websocket_connect(f"/ws/progress/{user.id}?ticket={make_ticket(user.id)}") as ws:
        ws.close()
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect(f"/ws/progress/{user.id}?ticket={make_ticket(other.id)}") as ws:
            ws.receive_json()
