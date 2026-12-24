import os
from typing import Optional
import uuid
import bcrypt
from dotenv import load_dotenv
from fastapi import Cookie, Depends, HTTPException, Response
from sqlalchemy import Row, select
from sqlmodel import Session
from app.models import User
from app.database import get_session

load_dotenv()
IS_PRODUCTION = os.getenv("RENDER") is not None or os.getenv("ENV") == "production"
SESSION_MAX_AGE = 3600 * 24 * 30
SPOTIFY_STATE_MAX_AGE = 600

def set_session_cookie(response: Response, session_id: str) -> None:
    response.set_cookie(
        key="session_id",
        value=session_id,
        httponly=True,
        samesite="none" if IS_PRODUCTION else "lax",
        secure=IS_PRODUCTION,
        max_age=SESSION_MAX_AGE,
        path="/"
    )

SPOTIFY_STATE_COOKIE = "spotify_auth_state"
# Chemin racine : derrière le relais du site, le retour de Spotify arrive sur /api/auth/callback et non /auth/callback
SPOTIFY_STATE_PATH = "/"

def set_spotify_state_cookie(response: Response, state: str) -> None:
    # Lax suffit : le retour de Spotify vers /auth/callback est une navigation de haut niveau (GET)
    response.set_cookie(
        key=SPOTIFY_STATE_COOKIE,
        value=state,
        httponly=True,
        max_age=SPOTIFY_STATE_MAX_AGE,
        samesite="lax",
        secure=IS_PRODUCTION,
        path=SPOTIFY_STATE_PATH
    )

def delete_spotify_state_cookie(response: Response) -> None:
    response.delete_cookie(
        key=SPOTIFY_STATE_COOKIE,
        path=SPOTIFY_STATE_PATH,
        httponly=True,
        samesite="lax",
        secure=IS_PRODUCTION
    )

async def get_current_user_id(session_id: Optional[str] = Cookie(None), db: Session = Depends(get_session)) -> int:
    if not session_id: raise HTTPException(status_code=401, detail="Non connecté")
    user_id = db.exec(select(User.id).where(User.session_id == session_id)).scalar()
    if user_id is None: raise HTTPException(status_code=401, detail="Utilisateur introuvable")
    return int(user_id)

async def get_current_user(session_id: Optional[str] = Cookie(None), db: Session = Depends(get_session)) -> User:
    if not session_id: raise HTTPException(status_code=401, detail="Non connecté")
    statement = select(User).where(User.session_id == session_id)
    result = db.exec(statement).first()
    if isinstance(result, Row): user = result[0]
    else: user = result
    if not user: raise HTTPException(status_code=401, detail="Session invalide")
    return user

def create_uuid_session():
    return str(uuid.uuid4())

def get_password_hash(password: str) -> str:
    # On encode la string en bytes (UTF-8)
    password_bytes = password.encode('utf-8')
    # On génère le sel et on hache
    # bcrypt >= 5 lève ValueError au-delà de 72 octets : la longueur est validée en amont (schémas)
    hashed = bcrypt.hashpw(password_bytes, bcrypt.gensalt())
    # On retourne une string pour le stockage en BDD
    return hashed.decode('utf-8')

def verify_password(plain_password: str, hashed_password: str) -> bool:
    try:
        password_bytes = plain_password.encode('utf-8')
        hashed_bytes = hashed_password.encode('utf-8')
        return bcrypt.checkpw(password_bytes, hashed_bytes)
    except Exception as e:
        # Hash invalide, mot de passe trop long (> 72 octets)... : jamais d'exception, simple refus
        print(f"Erreur vérification : {e}")
        return False