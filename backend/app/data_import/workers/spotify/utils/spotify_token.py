import base64
from datetime import datetime, timedelta, timezone
import os
import httpx
from sqlmodel import Session
from app.models import User, UserAccount
from app.analytics.api_calls import record_http_call
from sqlmodel import select

class SpotifyAccountNotLinkedError(Exception):
    pass


class SpotifyReconnectRequiredError(Exception):
    pass


class SpotifyTokenUnavailableError(Exception):
    pass


def _utc_now():
    return datetime.now(timezone.utc).replace(tzinfo=None)


async def get_valid_access_token(user: User, db: Session):
    statement = select(UserAccount).where(
        UserAccount.user_id == user.id, 
        UserAccount.provider == 'SPOTIFY'
    )
    account = db.exec(statement).first()

    if account is None:
        raise SpotifyAccountNotLinkedError("Aucun compte Spotify associé à cet utilisateur.")
    if account.access_token and account.expires_at and account.expires_at > _utc_now() + timedelta(seconds=60):
        return account.access_token
    if not account.refresh_token:
        raise SpotifyReconnectRequiredError
    client_id = os.getenv("SPOTIFY_CLIENT_ID", "").strip()
    client_secret = os.getenv("SPOTIFY_CLIENT_SECRET", "").strip()
    if not client_id or not client_secret:
        raise SpotifyTokenUnavailableError
    return await refresh_spotify_token(account, db, client_id, client_secret)

async def refresh_spotify_token(account: UserAccount, db: Session, client_id: str, client_secret: str):
    # 1. Préparer l'encodage Basic Auth pour Spotify
    auth_header = base64.b64encode(f"{client_id}:{client_secret}".encode()).decode()
    
    url = "https://accounts.spotify.com/api/token"
    payload = {
        "grant_type": "refresh_token",
        "refresh_token": account.refresh_token,
    }
    headers = {
        "Authorization": f"Basic {auth_header}",
        "Content-Type": "application/x-www-form-urlencoded",
    }

    try:
        async with httpx.AsyncClient() as client:
            response = await client.post(url, data=payload, headers=headers)
        record_http_call(url, response.status_code)
        data = response.json()
    except httpx.RequestError as exc:
        record_http_call(url, None)
        raise SpotifyTokenUnavailableError from exc
    except ValueError as exc:
        raise SpotifyTokenUnavailableError from exc

    if not isinstance(data, dict):
        raise SpotifyTokenUnavailableError
    if response.status_code == 400 and data.get("error") == "invalid_grant":
        raise SpotifyReconnectRequiredError
    token, seconds = data.get("access_token"), data.get("expires_in")
    if response.status_code != 200 or not isinstance(token, str) or not token or type(seconds) is not int or seconds <= 0:
        raise SpotifyTokenUnavailableError
    try:
        expires_at = _utc_now() + timedelta(seconds=seconds)
    except OverflowError as exc:
        raise SpotifyTokenUnavailableError from exc

    account.access_token = token
    account.expires_at = expires_at
    if isinstance(data.get("refresh_token"), str) and data["refresh_token"]:
        account.refresh_token = data["refresh_token"]
    db.add(account)
    db.commit()
    return token
