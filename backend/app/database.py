from dotenv import load_dotenv
from sqlmodel import SQLModel, Session, create_engine
from sqlalchemy import inspect, text
import os

# On importe les modèles pour que SQLModel sache qu'ils existent
from app.models import User, Track, TrackHistory 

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
    # SQLModel regarde maintenant dans son registre et y trouve User, Track, etc.
    SQLModel.metadata.create_all(engine)
    # create_all crée la table des lots mais ne touche pas aux historiques déjà déployés.
    with engine.begin() as connection:
        if "import_batch_id" not in {column["name"] for column in inspect(connection).get_columns("trackhistory")}:
            guard = "IF NOT EXISTS " if connection.dialect.name == "postgresql" else ""
            connection.execute(text(f"ALTER TABLE trackhistory ADD COLUMN {guard}import_batch_id INTEGER REFERENCES importbatch(id) ON DELETE SET NULL"))
        connection.execute(text("CREATE INDEX IF NOT EXISTS ix_trackhistory_import_batch_id ON trackhistory (import_batch_id)"))

def get_session():
    with Session(engine) as session:
        yield session
