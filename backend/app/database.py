from dotenv import load_dotenv
from sqlmodel import SQLModel, Session, create_engine
from migrations.v20261212_history import lock_schema_upgrade, upgrade
import os

# On importe les modèles pour que SQLModel sache qu'ils existent
from app.models import User, Track, TrackHistory 
import app.utils.user_time  # noqa: F401  (fonction to_local des connexions SQLite)

load_dotenv()
DATABASE_URL = os.getenv("DATABASE_URL")

def sql_echo_enabled(value=None) -> bool:
    """SQL_ECHO=1/true/yes/on active le journal SQL (paramètres inclus : session_id, tokens...).
    Désactivé par défaut ; ne jamais l'activer en production."""
    if os.getenv("RENDER"):  # jamais en production (Render)
        return False
    if value is None:
        value = os.getenv("SQL_ECHO", "")
    return str(value).strip().lower() in ("1", "true", "yes", "on")

def build_engine(url, echo=False):
    return create_engine(url, echo=echo, pool_recycle=300, pool_pre_ping=True)

engine = build_engine(DATABASE_URL, echo=sql_echo_enabled())

def create_db_and_tables():
    with engine.begin() as connection:
        lock_schema_upgrade(connection)
        SQLModel.metadata.create_all(connection)
        upgrade(connection)

def get_session():
    with Session(engine) as session:
        yield session
