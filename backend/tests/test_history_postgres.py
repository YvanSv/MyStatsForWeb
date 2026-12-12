import os
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path
from threading import Event
from time import monotonic, sleep
from uuid import uuid4

import pytest
from sqlalchemy import event, inspect, text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import DBAPIError
from sqlmodel import SQLModel, Session, create_engine, select

from app import database
from app.data.my.refresh import _save_recent_plays
from app.data_import.spotify import _save_spotify
from app.models import MusicProvider, Track, TrackHistory, TrackMapping, User


@pytest.fixture
def postgres():
    url = os.getenv("MYSTATS_TEST_POSTGRES_URL")
    if not url:
        pytest.skip("MYSTATS_TEST_POSTGRES_URL absent")
    admin = create_engine(url, isolation_level="AUTOCOMMIT")
    database_name = f"mystats_test_{uuid4().hex}"
    with admin.connect() as connection:
        connection.exec_driver_sql(f'CREATE DATABASE "{database_name}"')
    engine = create_engine(make_url(url).set(database=database_name))
    try:
        yield engine
    finally:
        engine.dispose()
        with admin.connect() as connection:
            connection.exec_driver_sql(f'DROP DATABASE "{database_name}"')
        admin.dispose()


def _assert_history_schema(engine):
    schema = inspect(engine)
    column = next(column for column in schema.get_columns("trackhistory") if column["name"] == "import_batch_id")
    assert column["nullable"]
    fk = next(fk for fk in schema.get_foreign_keys("trackhistory") if fk["constrained_columns"] == ["import_batch_id"])
    assert (fk["referred_table"], fk["options"]["ondelete"]) == ("importbatch", "SET NULL")
    indexes = {index["name"]: index["column_names"] for index in schema.get_indexes("trackhistory")}
    assert indexes["ix_trackhistory_import_batch_id"] == ["import_batch_id"]
    assert indexes["ix_trackhistory_user_played_id"] == ["user_id", "played_at", "id"]


def test_upgrade_historique_existant_idempotent(postgres, monkeypatch):
    SQLModel.metadata.create_all(postgres)
    with postgres.begin() as connection:
        connection.exec_driver_sql("ALTER TABLE trackhistory DROP COLUMN import_batch_id")
        connection.exec_driver_sql("DROP INDEX ix_trackhistory_user_played_id")
        connection.exec_driver_sql("DROP TABLE importbatch")
        connection.exec_driver_sql("""INSERT INTO "user" (id, email, display_name, isadmin)
                                   VALUES (1, 'local@test.example', 'Test', false)""")
        connection.exec_driver_sql("INSERT INTO track (id, title) VALUES (10, 'Titre')")
        connection.exec_driver_sql("""
            INSERT INTO trackhistory (id, played_at, ms_played, provider, user_id, track_id)
            VALUES (100, '2026-06-14 22:30:00', 60000, 'SPOTIFY', 1, 10)
        """)

    monkeypatch.setattr(database, "engine", postgres)
    database.create_db_and_tables()
    database.create_db_and_tables()
    _assert_history_schema(postgres)
    with postgres.begin() as connection:
        assert connection.exec_driver_sql("SELECT id, import_batch_id FROM trackhistory").one() == (100, None)
        connection.exec_driver_sql("""
            INSERT INTO importbatch (id, user_id, key, provider, created_at, added, duplicates, skipped)
            VALUES (1, 1, 'batch', 'SPOTIFY', '2026-06-15', 1, 0, 0)
        """)
        connection.exec_driver_sql("UPDATE trackhistory SET import_batch_id = 1")
        connection.exec_driver_sql("DELETE FROM importbatch WHERE id = 1")
        assert connection.exec_driver_sql("SELECT id, import_batch_id FROM trackhistory").one() == (100, None)


def test_script_neon_preserve_les_ecoutes_et_cree_le_schema_actuel(postgres):
    legacy_sql = """
        CREATE TABLE "user" (
            id serial PRIMARY KEY, email varchar NOT NULL, password_hash varchar,
            display_name varchar NOT NULL, spotify_email varchar, spotify_id varchar,
            session_id varchar, refresh_token varchar, access_token varchar, expires_at timestamp,
            perms jsonb, bio varchar(500), banner_url varchar, avatar_url varchar, slug varchar(30),
            last_spotify_sync varchar
        );
        CREATE TABLE artist (spotify_id varchar PRIMARY KEY, name varchar NOT NULL, image_url varchar);
        CREATE TABLE album (spotify_id varchar PRIMARY KEY, name varchar NOT NULL, image_url varchar, artist_id varchar NOT NULL);
        CREATE TABLE track (
            spotify_id varchar PRIMARY KEY, title varchar NOT NULL, duration_ms integer NOT NULL,
            artist_id varchar NOT NULL, album_id varchar NOT NULL
        );
        CREATE TABLE trackhistory (
            id serial PRIMARY KEY, played_at timestamp NOT NULL, ms_played integer NOT NULL,
            user_id integer NOT NULL, spotify_id varchar NOT NULL, artist_id varchar, album_id varchar
        );
        INSERT INTO "user" (id, email, display_name) VALUES (1, 'local@test.example', 'Test');
        INSERT INTO artist VALUES ('a', 'Groupe', NULL);
        INSERT INTO album VALUES ('b', 'Album', NULL, 'a');
        INSERT INTO track VALUES ('t', 'Titre', 60000, 'a', 'b');
        INSERT INTO trackhistory VALUES (100, '2026-06-14 22:30:00', 60000, 1, 't', 'a', 'b');
    """
    path = Path(__file__).resolve().parents[1] / "migrations" / "neon_multi_provider.sql"
    script = path.read_text(encoding="utf-8")
    with postgres.begin() as connection:
        connection.exec_driver_sql(legacy_sql)
    with pytest.raises(DBAPIError) as dry_run:
        with postgres.begin() as connection:
            connection.exec_driver_sql(script, execution_options={"no_parameters": True})
    assert str(dry_run.value.orig).startswith("DRY RUN OK")
    assert "legacy" not in inspect(postgres).get_schema_names()

    with postgres.begin() as connection:
        connection.exec_driver_sql(
            script.replace("dry_run boolean := true;", "dry_run boolean := false;"),
            execution_options={"no_parameters": True},
        )
        row = connection.exec_driver_sql("SELECT id, ms_played, import_batch_id FROM trackhistory").one()
        assert row == (100, 60000, None)
    _assert_history_schema(postgres)


@pytest.mark.parametrize("first_writer", ["import", "refresh"])
def test_import_et_sync_concurrents_ne_dupliquent_pas_ecoute(postgres, first_writer):
    SQLModel.metadata.create_all(postgres)
    with Session(postgres) as db:
        owner = User(email="owner@test.example", display_name="Test")
        track = Track(title="Titre")
        db.add_all([owner, track])
        db.flush()
        owner_id = owner.id
        db.add(TrackMapping(provider=MusicProvider.SPOTIFY, provider_id="test", track_id=track.id))
        db.commit()

    before_first_commit = Event()
    allow_first_commit = Event()
    second_connected = Event()
    second_pid = None

    def save(kind, first):
        nonlocal second_pid
        with Session(postgres) as db:
            if first:
                def hold_commit(_):
                    before_first_commit.set()
                    assert allow_first_commit.wait(10)

                event.listen(db, "before_commit", hold_commit, once=True)
            else:
                second_pid = db.execute(text("SELECT pg_backend_pid()")).scalar_one()
                second_connected.set()
            if kind == "import":
                result = _save_spotify([("test", datetime(2026, 6, 14, 22, 30), 60000, "Titre")], 1, owner_id, db)
                return result["added"], result["duplicates"]
            known, added = _save_recent_plays(db, owner_id, [
                {"track": {"id": "test", "duration_ms": 60000}, "played_at": "2026-06-15T00:30:00+02:00"}
            ])
            return added, int(known)

    with ThreadPoolExecutor(max_workers=2) as pool:
        first = pool.submit(save, first_writer, True)
        try:
            assert before_first_commit.wait(10)
            second = pool.submit(save, "refresh" if first_writer == "import" else "import", False)
            assert second_connected.wait(10)
            with postgres.connect().execution_options(isolation_level="AUTOCOMMIT") as connection:
                deadline = monotonic() + 5
                while monotonic() < deadline:
                    state = connection.execute(
                        text("SELECT wait_event_type FROM pg_stat_activity WHERE pid = :pid"), {"pid": second_pid}
                    ).scalar_one()
                    if state == "Lock":
                        break
                    assert not second.done()
                    sleep(0.02)
                else:
                    pytest.fail("La seconde écriture n'a pas attendu le verrou PostgreSQL")
        finally:
            allow_first_commit.set()
        assert first.result(timeout=10) == (1, 0)
        assert second.result(timeout=10) == (0, 1)

    with Session(postgres) as db:
        play = db.exec(select(TrackHistory)).one()
        assert play.played_at == datetime(2026, 6, 14, 22, 30)
        assert (play.import_batch_id is not None) == (first_writer == "import")
