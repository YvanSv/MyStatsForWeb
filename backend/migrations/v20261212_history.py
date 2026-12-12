"""Ajoute les lots d'import et l'index de parcours aux historiques existants."""

from sqlalchemy import inspect, text
from sqlalchemy.engine import Connection

from app.models import ImportBatch


def lock_schema_upgrade(connection: Connection) -> None:
    if connection.dialect.name == "postgresql":
        connection.execute(text("SELECT pg_advisory_xact_lock(749810043)"))


def upgrade(connection: Connection) -> None:
    ImportBatch.__table__.create(connection, checkfirst=True)
    columns = inspect(connection).get_columns("trackhistory")
    if not any(column["name"] == "import_batch_id" for column in columns):
        connection.execute(text(
            "ALTER TABLE trackhistory ADD COLUMN import_batch_id "
            "INTEGER REFERENCES importbatch(id) ON DELETE SET NULL"
        ))
    connection.execute(text(
        "CREATE INDEX IF NOT EXISTS ix_trackhistory_import_batch_id ON trackhistory (import_batch_id)"
    ))
    connection.execute(text(
        "CREATE INDEX IF NOT EXISTS ix_trackhistory_user_played_id ON trackhistory (user_id, played_at, id)"
    ))


if __name__ == "__main__":
    from app.database import engine

    with engine.begin() as connection:
        lock_schema_upgrade(connection)
        upgrade(connection)
