"""Migration ancien schéma (spotify_id texte) -> schéma multi-provider (ids entiers + mappings).

Usage (depuis backend/) :  python -m migrations.multi_provider [--dry-run]
DATABASE_URL est lue dans l'environnement ou le .env (jamais affichée).

Tout s'exécute dans UNE transaction : en cas d'erreur ou d'écart de contrôle, ROLLBACK.
Les anciennes tables sont déplacées dans le schéma `legacy` (sauvegarde interne, rien n'est supprimé).
"""
import argparse
import os
import sys
import time

from sqlalchemy import create_engine, text

# --- Schéma attendu avant migration (noms de colonnes) ---
OLD_COLUMNS = {
    "user": {"id", "email", "password_hash", "display_name", "avatar_url", "banner_url", "bio", "slug", "perms",
             "spotify_email", "spotify_id", "session_id", "refresh_token", "access_token", "expires_at",
             "last_spotify_sync"},
    "artist": {"spotify_id", "name", "image_url"},
    "album": {"spotify_id", "name", "image_url", "artist_id"},
    "track": {"spotify_id", "title", "duration_ms", "artist_id", "album_id"},
    "trackhistory": {"id", "played_at", "ms_played", "user_id", "spotify_id", "artist_id", "album_id"},
}
ENUM_VALUES = {
    "musicprovider": {"SPOTIFY", "APPLE_MUSIC", "ISRC", "MUSICBRAINZ"},
    "mergeentitytype": {"ARTIST", "ALBUM", "TRACK"},
    "mergestatus": {"PENDING", "COMPLETED", "REJECTED"},
}
SPOTIFY = "SPOTIFY"  # valeur MusicProvider.SPOTIFY (str) utilisée par le code actuel, aussi dans UserAccount.provider
SEQ_TABLES = ["user", "useraccount", "artist", "album", "track", "trackhistory",
              "artistmapping", "albummapping", "trackmapping", "mergerequest", "createrequest", "importbatch"]


class MigrationError(Exception):
    pass


# --- Logique pure (testée sans base) ---

def check_preconditions(found_columns, public_tables, legacy_exists, existing_enums=None):
    """found_columns: {table: set(colonnes)} du schéma public. Retourne la liste des erreurs (vide = OK)."""
    errors = []
    if legacy_exists:
        errors.append("Le schéma `legacy` existe déjà : migration déjà tentée/faite (rien à faire, ou le renommer/supprimer à la main).")
    if "id" in found_columns.get("artist", set()):
        errors.append("public.artist a déjà une colonne `id` : la base semble déjà migrée.")
    for table, expected in OLD_COLUMNS.items():
        found = found_columns.get(table)
        if found is None:
            errors.append(f"Table public.{table} absente.")
            continue
        missing, extra = sorted(expected - found), sorted(found - expected)
        if missing or extra:
            errors.append(f"Table public.{table} inattendue : colonnes manquantes={missing} colonnes en trop={extra}")
    unexpected = sorted(set(public_tables) - set(OLD_COLUMNS))
    if unexpected:
        errors.append(f"Tables inattendues dans public : {unexpected} (à examiner/supprimer à la main avant de relancer).")
    for name, labels in (existing_enums or {}).items():
        missing = sorted(ENUM_VALUES.get(name, set()) - set(labels))
        if missing:
            errors.append(f"Le type enum public.{name} existe déjà mais sans les valeurs {missing}.")
    return errors


def build_database_url(raw):
    if not raw:
        raise MigrationError("DATABASE_URL absente (environnement ou .env).")
    if raw.startswith("postgres://"):
        raw = "postgresql://" + raw[len("postgres://"):]
    return raw


# --- Accès base ---

def read_catalog(conn):
    rows = conn.execute(text(
        "SELECT c.table_name, c.column_name FROM information_schema.columns c "
        "JOIN information_schema.tables t USING (table_schema, table_name) "
        "WHERE c.table_schema='public' AND t.table_type='BASE TABLE'")).all()
    cols = {}
    for t, c in rows:
        cols.setdefault(t, set()).add(c)
    legacy = conn.execute(text("SELECT 1 FROM information_schema.schemata WHERE schema_name='legacy'")).first() is not None
    enums = {}
    for n, l in conn.execute(text(
            "SELECT t.typname, e.enumlabel FROM pg_type t JOIN pg_enum e ON e.enumtypid=t.oid "
            "JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public'")):
        enums.setdefault(n, set()).add(l)
    return cols, list(cols), legacy, enums


MIGRATION_SQL = [
    # Tables de correspondance ancien id texte -> nouvel id entier (temporaires, PK = index de jointure)
    "CREATE TEMP TABLE _map_artist (old_id text PRIMARY KEY, new_id integer NOT NULL) ON COMMIT DROP",
    "CREATE TEMP TABLE _map_album (old_id text PRIMARY KEY, new_id integer NOT NULL) ON COMMIT DROP",
    "CREATE TEMP TABLE _map_track (old_id text PRIMARY KEY, new_id integer NOT NULL) ON COMMIT DROP",
    "INSERT INTO _map_artist SELECT spotify_id, row_number() OVER (ORDER BY spotify_id) FROM legacy.artist",
    "INSERT INTO _map_album SELECT spotify_id, row_number() OVER (ORDER BY spotify_id) FROM legacy.album",
    "INSERT INTO _map_track SELECT spotify_id, row_number() OVER (ORDER BY spotify_id) FROM legacy.track",

    # Utilisateurs (mêmes ids) + un UserAccount par utilisateur ayant un spotify_id
    """INSERT INTO public."user" (id, email, password_hash, display_name, slug, avatar_url, banner_url, bio, perms, isadmin, session_id)
       SELECT id, email, password_hash, display_name, slug, avatar_url, banner_url, bio, perms, false, session_id
       FROM legacy."user" """,
    """INSERT INTO public.useraccount (provider, provider_user_id, provider_email, access_token, refresh_token, expires_at, user_id)
       SELECT :sp, spotify_id, spotify_email, access_token, refresh_token, expires_at, id
       FROM legacy."user" WHERE spotify_id IS NOT NULL ORDER BY id""",

    # Artistes / albums / titres
    "INSERT INTO public.artist (id, name, image_url) SELECT m.new_id, a.name, a.image_url FROM legacy.artist a JOIN _map_artist m ON m.old_id=a.spotify_id",
    "INSERT INTO public.artistmapping (provider, provider_id, artist_id) SELECT :sp, old_id, new_id FROM _map_artist ORDER BY new_id",
    """INSERT INTO public.album (id, name, image_url, artist_id)
       SELECT m.new_id, a.name, a.image_url, ma.new_id
       FROM legacy.album a JOIN _map_album m ON m.old_id=a.spotify_id JOIN _map_artist ma ON ma.old_id=a.artist_id""",
    "INSERT INTO public.albummapping (provider, provider_id, album_id) SELECT :sp, old_id, new_id FROM _map_album ORDER BY new_id",
    """INSERT INTO public.track (id, title, duration_ms, artist_id, album_id)
       SELECT m.new_id, t.title, t.duration_ms, ma.new_id, mb.new_id
       FROM legacy.track t JOIN _map_track m ON m.old_id=t.spotify_id
       LEFT JOIN _map_artist ma ON ma.old_id=t.artist_id
       LEFT JOIN _map_album mb ON mb.old_id=t.album_id""",
    "INSERT INTO public.trackmapping (provider, provider_id, track_id) SELECT :sp, old_id, new_id FROM _map_track ORDER BY new_id",

    # Historique (mêmes ids)
    """INSERT INTO public.trackhistory (id, played_at, ms_played, provider, user_id, track_id, artist_id, album_id)
       SELECT h.id, h.played_at, h.ms_played, :sp, h.user_id, mt.new_id, ma.new_id, mb.new_id
       FROM legacy.trackhistory h
       JOIN _map_track mt ON mt.old_id=h.spotify_id
       LEFT JOIN _map_artist ma ON ma.old_id=h.artist_id
       LEFT JOIN _map_album mb ON mb.old_id=h.album_id""",
]

# Chaque contrôle : (libellé, SQL retournant (attendu, obtenu))
CHECKS = [
    ("user", 'SELECT (SELECT count(*) FROM legacy."user"), (SELECT count(*) FROM public."user")'),
    ("useraccount (spotify_id non nul)", 'SELECT (SELECT count(*) FROM legacy."user" WHERE spotify_id IS NOT NULL), (SELECT count(*) FROM public.useraccount)'),
    ("artist", "SELECT (SELECT count(*) FROM legacy.artist), (SELECT count(*) FROM public.artist)"),
    ("artistmapping", "SELECT (SELECT count(*) FROM legacy.artist), (SELECT count(*) FROM public.artistmapping)"),
    ("album", "SELECT (SELECT count(*) FROM legacy.album), (SELECT count(*) FROM public.album)"),
    ("albummapping", "SELECT (SELECT count(*) FROM legacy.album), (SELECT count(*) FROM public.albummapping)"),
    ("track", "SELECT (SELECT count(*) FROM legacy.track), (SELECT count(*) FROM public.track)"),
    ("trackmapping", "SELECT (SELECT count(*) FROM legacy.track), (SELECT count(*) FROM public.trackmapping)"),
    ("trackhistory", "SELECT (SELECT count(*) FROM legacy.trackhistory), (SELECT count(*) FROM public.trackhistory)"),
    ("somme ms_played", "SELECT (SELECT coalesce(sum(ms_played),0) FROM legacy.trackhistory), (SELECT coalesce(sum(ms_played),0) FROM public.trackhistory)"),
    ("historique par utilisateur (écarts)", """SELECT 0, count(*) FROM (
        SELECT coalesce(a.user_id,b.user_id) FROM
        (SELECT user_id, count(*) c FROM legacy.trackhistory GROUP BY 1) a
        FULL JOIN (SELECT user_id, count(*) c FROM public.trackhistory GROUP BY 1) b ON a.user_id=b.user_id
        WHERE a.c IS DISTINCT FROM b.c) x"""),
    ("historique sans titre (orphelins)", "SELECT 0, count(*) FROM public.trackhistory h LEFT JOIN public.track t ON t.id=h.track_id WHERE h.track_id IS NULL OR t.id IS NULL"),
    ("historique dont le titre ne correspond pas à l'ancien spotify_id",
     """SELECT 0, count(*) FROM public.trackhistory h JOIN legacy.trackhistory lh ON lh.id=h.id
        LEFT JOIN public.trackmapping tm ON tm.track_id=h.track_id AND tm.provider='SPOTIFY' AND tm.provider_id=lh.spotify_id
        WHERE tm.id IS NULL"""),
    ("historique dont artist_id ne correspond pas",
     """SELECT 0, count(*) FROM public.trackhistory h JOIN legacy.trackhistory lh ON lh.id=h.id
        LEFT JOIN public.artistmapping m ON m.artist_id=h.artist_id AND m.provider='SPOTIFY' AND m.provider_id=lh.artist_id
        WHERE (lh.artist_id IS NULL) <> (h.artist_id IS NULL) OR (lh.artist_id IS NOT NULL AND m.id IS NULL)"""),
    ("historique dont album_id ne correspond pas",
     """SELECT 0, count(*) FROM public.trackhistory h JOIN legacy.trackhistory lh ON lh.id=h.id
        LEFT JOIN public.albummapping m ON m.album_id=h.album_id AND m.provider='SPOTIFY' AND m.provider_id=lh.album_id
        WHERE (lh.album_id IS NULL) <> (h.album_id IS NULL) OR (lh.album_id IS NOT NULL AND m.id IS NULL)"""),
    ("titres dont artist/album ne correspondent pas",
     """SELECT 0, count(*) FROM public.track t JOIN public.trackmapping tm ON tm.track_id=t.id JOIN legacy.track lt ON lt.spotify_id=tm.provider_id
        LEFT JOIN public.artistmapping ma ON ma.artist_id=t.artist_id AND ma.provider_id=lt.artist_id
        LEFT JOIN public.albummapping mb ON mb.album_id=t.album_id AND mb.provider_id=lt.album_id
        WHERE (lt.artist_id IS NOT NULL AND ma.id IS NULL) OR (lt.album_id IS NOT NULL AND mb.id IS NULL)"""),
    ("mappings dupliqués (artist+album+track)",
     """SELECT 0, (SELECT count(*) - count(DISTINCT (provider, provider_id)) FROM public.artistmapping)
              + (SELECT count(*) - count(DISTINCT (provider, provider_id)) FROM public.albummapping)
              + (SELECT count(*) - count(DISTINCT (provider, provider_id)) FROM public.trackmapping)"""),
]


def reset_sequences(conn):
    for t in SEQ_TABLES:
        conn.execute(text(
            f"SELECT setval(pg_get_serial_sequence('public.\"{t}\"', 'id'), "
            f"coalesce((SELECT max(id) FROM public.\"{t}\"), 1), (SELECT max(id) IS NOT NULL FROM public.\"{t}\"))"))


def counts(conn, schema, tables):
    return {t: conn.execute(text(f'SELECT count(*) FROM {schema}."{t}"')).scalar() for t in tables}


def run(url, dry_run):
    from sqlmodel import SQLModel
    import app.models  # noqa: F401  (enregistre les modèles actuels dans SQLModel.metadata)

    engine = create_engine(url)
    t0 = time.time()
    with engine.connect() as conn:
        trans = conn.begin()
        try:
            conn.execute(text("SET LOCAL lock_timeout = '30s'"))
            conn.execute(text("SET LOCAL search_path TO public"))
            cols, tables, legacy, enums = read_catalog(conn)
            errors = check_preconditions(cols, tables, legacy, enums)
            if errors:
                raise MigrationError("Préconditions non remplies, rien n'a été modifié :\n  - " + "\n  - ".join(errors))
            before = counts(conn, "public", list(OLD_COLUMNS))
            print("Préconditions OK. Lignes avant :", before)

            conn.execute(text("CREATE SCHEMA legacy"))
            for t in OLD_COLUMNS:
                conn.execute(text(f'ALTER TABLE public."{t}" SET SCHEMA legacy'))
            SQLModel.metadata.create_all(conn)
            for sql in MIGRATION_SQL:
                conn.execute(text(sql), {"sp": SPOTIFY} if ":sp" in sql else {})
            reset_sequences(conn)

            failures = []
            print("\nContrôles (attendu / obtenu) :")
            for label, sql in CHECKS:
                exp, got = conn.execute(text(sql)).one()
                ok = exp == got
                print(f"  [{'OK' if ok else 'ÉCART'}] {label}: {exp} / {got}")
                if not ok:
                    failures.append(label)
            if failures:
                raise MigrationError("Écarts de contrôle : " + ", ".join(failures))

            after = counts(conn, "public", ["user", "useraccount", "artist", "album", "track", "trackhistory",
                                            "artistmapping", "albummapping", "trackmapping"])
            print("\nLignes après :", after)
        except BaseException:
            trans.rollback()
            raise
        if dry_run:
            trans.rollback()
            print(f"\nDRY-RUN terminé en {time.time()-t0:.1f}s : ROLLBACK, aucune modification.")
        else:
            trans.commit()
            print(f"\nMigration COMMITTÉE en {time.time()-t0:.1f}s. Anciennes tables conservées dans le schéma `legacy`.")


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--dry-run", action="store_true", help="exécute tout puis ROLLBACK")
    args = p.parse_args(argv)
    try:
        from dotenv import load_dotenv
        load_dotenv()
        run(build_database_url(os.getenv("DATABASE_URL")), args.dry_run)
    except MigrationError as e:
        print(f"ÉCHEC : {e}\nTransaction annulée (ROLLBACK).", file=sys.stderr)
        return 1
    except Exception as e:  # ne jamais afficher l'URL : on n'imprime que le type et le message du pilote
        print(f"ÉCHEC ({type(e).__name__}) : {str(e).splitlines()[0] if str(e) else ''}\nTransaction annulée (ROLLBACK).", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
