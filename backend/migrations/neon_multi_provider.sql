-- =====================================================================================
-- Migration Neon : ancien schéma (spotify_id texte) -> schéma multi-provider (ids entiers)
-- À coller TEL QUEL dans l'éditeur SQL de Neon (une seule instruction DO = atomique).
--
--  1. Laisser  dry_run := true  : essai à blanc. Il se termine VOLONTAIREMENT par une erreur
--     "DRY RUN OK — aucun changement. Rapport : ..." (tout est annulé). C'est le résultat attendu.
--  2. Passer dry_run à false, relancer : migration réelle (les anciennes tables restent dans
--     le schéma `legacy`, rien n'est supprimé). Suspendre le backend avant.
-- Toute erreur (préconditions, contrôles) annule tout : la base reste inchangée.
-- =====================================================================================
DO $mig$
DECLARE
    dry_run boolean := true;      -- <<< passer à false pour appliquer
    t0      timestamptz := clock_timestamp();
    exp_cols text[] := ARRAY[
        'user.id integer NOT NULL','user.email character varying NOT NULL','user.password_hash character varying',
        'user.display_name character varying NOT NULL','user.spotify_email character varying','user.spotify_id character varying',
        'user.session_id character varying','user.refresh_token character varying','user.access_token character varying',
        'user.expires_at timestamp without time zone','user.perms jsonb','user.bio character varying(500)',
        'user.banner_url character varying','user.avatar_url character varying','user.slug character varying(30)',
        'user.last_spotify_sync character varying',
        'artist.spotify_id character varying NOT NULL','artist.name character varying NOT NULL','artist.image_url character varying',
        'album.spotify_id character varying NOT NULL','album.name character varying NOT NULL','album.image_url character varying',
        'album.artist_id character varying NOT NULL',
        'track.spotify_id character varying NOT NULL','track.title character varying NOT NULL','track.duration_ms integer NOT NULL',
        'track.artist_id character varying NOT NULL','track.album_id character varying NOT NULL',
        'trackhistory.id integer NOT NULL','trackhistory.played_at timestamp without time zone NOT NULL',
        'trackhistory.ms_played integer NOT NULL','trackhistory.user_id integer NOT NULL',
        'trackhistory.spotify_id character varying NOT NULL','trackhistory.artist_id character varying',
        'trackhistory.album_id character varying'];
    old_tables text[] := ARRAY['user','artist','album','track','trackhistory'];
    found_cols text[];
    diff_missing text;
    diff_extra text;
    problems text := '';
    r record;
    tbl text;
    before jsonb;
    after jsonb;
    errs text := '';
    lines text := '';
    n_derived_artist bigint;
    n_derived_album bigint;
    report text;
BEGIN
    SET LOCAL lock_timeout = '30s';
    SET LOCAL statement_timeout = 0;
    SET LOCAL search_path TO public, pg_catalog;

    -- ============================ PRÉCONDITIONS (lecture seule) ============================
    IF EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = 'legacy') THEN
        problems := problems || E'\n- Le schéma `legacy` existe déjà : migration déjà tentée/faite (rien à faire).';
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='artist' AND column_name='id') THEN
        problems := problems || E'\n- public.artist a déjà une colonne `id` : la base semble déjà migrée.';
    END IF;

    SELECT coalesce(array_agg(c.table_name || '.' || c.column_name || ' ' || c.data_type
                  || coalesce('(' || c.character_maximum_length || ')', '')
                  || CASE WHEN c.is_nullable = 'NO' THEN ' NOT NULL' ELSE '' END), '{}')
      INTO found_cols
      FROM information_schema.columns c
      JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name
     WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE' AND c.table_name = ANY (old_tables);
    SELECT string_agg(x, E'\n    ' ORDER BY x) INTO diff_missing FROM unnest(exp_cols) x WHERE x <> ALL (found_cols);
    SELECT string_agg(x, E'\n    ' ORDER BY x) INTO diff_extra FROM unnest(found_cols) x WHERE x <> ALL (exp_cols);
    IF diff_missing IS NOT NULL THEN
        problems := problems || E'\n- Colonnes attendues absentes ou différentes (table.colonne type) :\n    ' || diff_missing;
    END IF;
    IF diff_extra IS NOT NULL THEN
        problems := problems || E'\n- Colonnes présentes mais non prévues :\n    ' || diff_extra;
    END IF;

    FOREACH tbl IN ARRAY old_tables LOOP
        IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name=tbl AND table_type='BASE TABLE') THEN
            problems := problems || format(E'\n- Table public.%I absente.', tbl);
        END IF;
    END LOOP;

    SELECT string_agg(table_name || ' (' || table_type || ')', ', ' ORDER BY table_name) INTO diff_extra
      FROM information_schema.tables WHERE table_schema='public' AND table_name <> ALL (old_tables);
    IF diff_extra IS NOT NULL THEN
        problems := problems || E'\n- Tables/vues inattendues dans public : ' || diff_extra;
    END IF;

    SELECT string_agg(t.typname, ', ' ORDER BY t.typname) INTO diff_extra
      FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
     WHERE n.nspname = 'public' AND t.typname IN ('musicprovider','mergeentitytype','mergestatus');
    IF diff_extra IS NOT NULL THEN
        problems := problems || E'\n- Types déjà présents dans public (à supprimer à la main s''ils sont inutiles) : ' || diff_extra;
    END IF;

    SELECT string_agg(sequencename, ', ' ORDER BY sequencename) INTO diff_extra
      FROM pg_sequences WHERE schemaname='public' AND sequencename NOT IN ('user_id_seq','trackhistory_id_seq');
    IF diff_extra IS NOT NULL THEN
        problems := problems || E'\n- Séquences inattendues dans public : ' || diff_extra;
    END IF;

    IF problems <> '' THEN
        RAISE EXCEPTION E'Préconditions non remplies, RIEN n''a été modifié :%', problems;
    END IF;

    before := jsonb_build_object(
        'user', (SELECT count(*) FROM public."user"),
        'artist', (SELECT count(*) FROM public.artist),
        'album', (SELECT count(*) FROM public.album),
        'track', (SELECT count(*) FROM public.track),
        'trackhistory', (SELECT count(*) FROM public.trackhistory),
        'ms_played', (SELECT coalesce(sum(ms_played), 0) FROM public.trackhistory));

    -- ============================ ANCIENNES TABLES -> legacy ============================
    CREATE SCHEMA legacy;
    ALTER TABLE public."user"        SET SCHEMA legacy;   -- les index, contraintes et séquences (user_id_seq) suivent
    ALTER TABLE public.artist        SET SCHEMA legacy;
    ALTER TABLE public.album         SET SCHEMA legacy;
    ALTER TABLE public.track         SET SCHEMA legacy;
    ALTER TABLE public.trackhistory  SET SCHEMA legacy;   -- (trackhistory_id_seq suit aussi)

    -- ============================ NOUVEAU SCHÉMA (= SQLModel.metadata.create_all) ============================
    CREATE TYPE mergeentitytype AS ENUM ('ARTIST', 'ALBUM', 'TRACK');
    CREATE TYPE mergestatus AS ENUM ('PENDING', 'COMPLETED', 'REJECTED');
    CREATE TYPE musicprovider AS ENUM ('SPOTIFY', 'APPLE_MUSIC', 'ISRC', 'MUSICBRAINZ');
    CREATE TABLE artist (
        id SERIAL NOT NULL,
        name VARCHAR NOT NULL,
        image_url VARCHAR,
        PRIMARY KEY (id)
    );
    CREATE INDEX ix_artist_name ON artist (name);
    CREATE TABLE createrequest (
        id SERIAL NOT NULL,
        track_id INTEGER NOT NULL,
        match_data JSON NOT NULL,
        created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
        reason VARCHAR(500),
        PRIMARY KEY (id)
    );
    CREATE TABLE mergerequest (
        id SERIAL NOT NULL,
        entity_type mergeentitytype NOT NULL,
        status mergestatus NOT NULL,
        priority VARCHAR NOT NULL,
        duplicate_id INTEGER NOT NULL,
        target_id INTEGER NOT NULL,
        created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
        reason VARCHAR(500),
        PRIMARY KEY (id)
    );
    CREATE INDEX ix_mergerequest_duplicate_id ON mergerequest (duplicate_id);
    CREATE INDEX ix_mergerequest_entity_type ON mergerequest (entity_type);
    CREATE INDEX ix_mergerequest_status ON mergerequest (status);
    CREATE INDEX ix_mergerequest_target_id ON mergerequest (target_id);
    CREATE TABLE "user" (
        id SERIAL NOT NULL,
        email VARCHAR NOT NULL,
        password_hash VARCHAR,
        display_name VARCHAR NOT NULL,
        slug VARCHAR,
        avatar_url TEXT,
        banner_url TEXT,
        bio VARCHAR(500),
        perms JSON,
        isadmin BOOLEAN NOT NULL,
        session_id VARCHAR,
        PRIMARY KEY (id)
    );
    CREATE UNIQUE INDEX ix_user_email ON "user" (email);
    CREATE INDEX ix_user_session_id ON "user" (session_id);
    CREATE UNIQUE INDEX ix_user_slug ON "user" (slug);
    CREATE TABLE album (
        id SERIAL NOT NULL,
        name VARCHAR NOT NULL,
        image_url VARCHAR,
        artist_id INTEGER NOT NULL,
        PRIMARY KEY (id),
        FOREIGN KEY(artist_id) REFERENCES artist (id)
    );
    CREATE INDEX ix_album_name ON album (name);
    CREATE TABLE artistmapping (
        id SERIAL NOT NULL,
        provider musicprovider NOT NULL,
        provider_id VARCHAR NOT NULL,
        artist_id INTEGER NOT NULL,
        PRIMARY KEY (id),
        FOREIGN KEY(artist_id) REFERENCES artist (id)
    );
    CREATE INDEX ix_artistmapping_provider ON artistmapping (provider);
    CREATE INDEX ix_artistmapping_provider_id ON artistmapping (provider_id);
    CREATE TABLE useraccount (
        id SERIAL NOT NULL,
        provider VARCHAR NOT NULL,
        provider_user_id VARCHAR NOT NULL,
        provider_email VARCHAR,
        access_token VARCHAR,
        refresh_token VARCHAR,
        expires_at TIMESTAMP WITHOUT TIME ZONE,
        user_id INTEGER NOT NULL,
        PRIMARY KEY (id),
        CONSTRAINT uq_useraccount_provider_user UNIQUE (provider, provider_user_id),
        FOREIGN KEY(user_id) REFERENCES "user" (id)
    );
    CREATE INDEX ix_useraccount_provider ON useraccount (provider);
    CREATE INDEX ix_useraccount_provider_user_id ON useraccount (provider_user_id);
    CREATE TABLE albummapping (
        id SERIAL NOT NULL,
        provider musicprovider NOT NULL,
        provider_id VARCHAR NOT NULL,
        album_id INTEGER NOT NULL,
        PRIMARY KEY (id),
        FOREIGN KEY(album_id) REFERENCES album (id)
    );
    CREATE INDEX ix_albummapping_provider ON albummapping (provider);
    CREATE INDEX ix_albummapping_provider_id ON albummapping (provider_id);
    CREATE TABLE track (
        id SERIAL NOT NULL,
        title VARCHAR NOT NULL,
        duration_ms INTEGER,
        artist_id INTEGER,
        album_id INTEGER,
        PRIMARY KEY (id),
        FOREIGN KEY(artist_id) REFERENCES artist (id),
        FOREIGN KEY(album_id) REFERENCES album (id)
    );
    CREATE INDEX ix_track_title ON track (title);
    CREATE TABLE importbatch (
        id SERIAL NOT NULL,
        user_id INTEGER NOT NULL,
        key VARCHAR NOT NULL,
        provider musicprovider NOT NULL,
        created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
        undone_at TIMESTAMP WITHOUT TIME ZONE,
        added INTEGER NOT NULL,
        duplicates INTEGER NOT NULL,
        skipped INTEGER NOT NULL,
        PRIMARY KEY (id),
        CONSTRAINT uq_importbatch_user_key UNIQUE (user_id, key),
        FOREIGN KEY(user_id) REFERENCES "user" (id) ON DELETE CASCADE
    );
    CREATE INDEX ix_importbatch_user_id ON importbatch (user_id);
    CREATE TABLE apicallstat (
        id SERIAL NOT NULL,
        minute TIMESTAMP WITHOUT TIME ZONE NOT NULL,
        provider VARCHAR(20) NOT NULL,
        endpoint VARCHAR(80) NOT NULL,
        user_id INTEGER,
        calls INTEGER NOT NULL,
        errors INTEGER NOT NULL,
        rate_limited INTEGER NOT NULL,
        PRIMARY KEY (id),
        FOREIGN KEY(user_id) REFERENCES "user" (id) ON DELETE CASCADE
    );
    CREATE INDEX ix_apicallstat_minute_provider ON apicallstat (minute, provider);
    CREATE INDEX ix_apicallstat_user_id ON apicallstat (user_id);
    CREATE TABLE spotifyqueuestat (
        id SERIAL NOT NULL,
        minute TIMESTAMP WITHOUT TIME ZONE NOT NULL,
        task VARCHAR(40) NOT NULL,
        user_id INTEGER,
        tasks INTEGER NOT NULL,
        wait_ms INTEGER NOT NULL,
        max_wait_ms INTEGER NOT NULL,
        run_ms INTEGER NOT NULL,
        PRIMARY KEY (id),
        FOREIGN KEY(user_id) REFERENCES "user" (id) ON DELETE CASCADE
    );
    CREATE INDEX ix_spotifyqueuestat_minute ON spotifyqueuestat (minute);
    CREATE INDEX ix_spotifyqueuestat_user_id ON spotifyqueuestat (user_id);
    CREATE TABLE usageevent (
        id SERIAL NOT NULL,
        name VARCHAR(40) NOT NULL,
        path VARCHAR(120),
        props JSON,
        user_id INTEGER,
        visitor_id VARCHAR(36),
        created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
        PRIMARY KEY (id),
        FOREIGN KEY(user_id) REFERENCES "user" (id) ON DELETE CASCADE
    );
    CREATE INDEX ix_usageevent_created_at ON usageevent (created_at);
    CREATE INDEX ix_usageevent_name_created ON usageevent (name, created_at);
    CREATE INDEX ix_usageevent_user_id ON usageevent (user_id);
    CREATE INDEX ix_usageevent_visitor_id ON usageevent (visitor_id);
    CREATE TABLE trackhistory (
        id SERIAL NOT NULL,
        played_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
        ms_played INTEGER NOT NULL,
        provider musicprovider NOT NULL,
        user_id INTEGER NOT NULL,
        import_batch_id INTEGER,
        track_id INTEGER NOT NULL,
        artist_id INTEGER,
        album_id INTEGER,
        PRIMARY KEY (id)
    );
    CREATE TABLE trackmapping (
        id SERIAL NOT NULL,
        provider musicprovider NOT NULL,
        provider_id VARCHAR NOT NULL,
        track_id INTEGER NOT NULL,
        PRIMARY KEY (id),
        FOREIGN KEY(track_id) REFERENCES track (id)
    );
    CREATE INDEX ix_trackmapping_provider ON trackmapping (provider);
    CREATE INDEX ix_trackmapping_provider_id ON trackmapping (provider_id);

    -- ============================ COPIE DES DONNÉES ============================
    -- Tables d'aide permanentes (ancien id texte -> nouvel id entier), conservées dans legacy
    CREATE TABLE legacy._map_artist (old_id varchar PRIMARY KEY, new_id integer NOT NULL UNIQUE);
    CREATE TABLE legacy._map_album  (old_id varchar PRIMARY KEY, new_id integer NOT NULL UNIQUE);
    CREATE TABLE legacy._map_track  (old_id varchar PRIMARY KEY, new_id integer NOT NULL UNIQUE);
    INSERT INTO legacy._map_artist SELECT spotify_id, row_number() OVER (ORDER BY spotify_id) FROM legacy.artist;
    INSERT INTO legacy._map_album  SELECT spotify_id, row_number() OVER (ORDER BY spotify_id) FROM legacy.album;
    INSERT INTO legacy._map_track  SELECT spotify_id, row_number() OVER (ORDER BY spotify_id) FROM legacy.track;

    -- Utilisateurs (mêmes ids, perms jsonb -> json, non admin) + un compte Spotify par utilisateur qui en a un
    INSERT INTO public."user" (id, email, password_hash, display_name, slug, avatar_url, banner_url, bio, perms, isadmin, session_id)
    SELECT id, email, password_hash, display_name, slug, avatar_url, banner_url, bio, perms::json, false, session_id
      FROM legacy."user";
    INSERT INTO public.useraccount (provider, provider_user_id, provider_email, access_token, refresh_token, expires_at, user_id)
    SELECT 'SPOTIFY', spotify_id, spotify_email, access_token, refresh_token, expires_at, id
      FROM legacy."user" WHERE spotify_id IS NOT NULL ORDER BY id;

    -- Artistes / albums / titres + mappings SPOTIFY
    INSERT INTO public.artist (id, name, image_url)
    SELECT m.new_id, a.name, a.image_url FROM legacy.artist a JOIN legacy._map_artist m ON m.old_id = a.spotify_id;
    INSERT INTO public.artistmapping (provider, provider_id, artist_id)
    SELECT 'SPOTIFY'::musicprovider, old_id, new_id FROM legacy._map_artist ORDER BY new_id;

    INSERT INTO public.album (id, name, image_url, artist_id)
    SELECT m.new_id, a.name, a.image_url, ma.new_id
      FROM legacy.album a
      JOIN legacy._map_album m ON m.old_id = a.spotify_id
      JOIN legacy._map_artist ma ON ma.old_id = a.artist_id;
    INSERT INTO public.albummapping (provider, provider_id, album_id)
    SELECT 'SPOTIFY'::musicprovider, old_id, new_id FROM legacy._map_album ORDER BY new_id;

    INSERT INTO public.track (id, title, duration_ms, artist_id, album_id)
    SELECT m.new_id, t.title, t.duration_ms, ma.new_id, mb.new_id
      FROM legacy.track t
      JOIN legacy._map_track m ON m.old_id = t.spotify_id
      LEFT JOIN legacy._map_artist ma ON ma.old_id = t.artist_id
      LEFT JOIN legacy._map_album mb ON mb.old_id = t.album_id;
    INSERT INTO public.trackmapping (provider, provider_id, track_id)
    SELECT 'SPOTIFY'::musicprovider, old_id, new_id FROM legacy._map_track ORDER BY new_id;

    ANALYZE legacy._map_artist; ANALYZE legacy._map_album; ANALYZE legacy._map_track; ANALYZE public.track;  -- plans corrects pour la grosse jointure

    -- Historique (mêmes ids). artist_id/album_id : valeur remappée si elle existe, SINON (NULL ou
    -- référence orpheline) dérivée du titre de l'écoute (équivalent de repair_track_history).
    INSERT INTO public.trackhistory (id, played_at, ms_played, provider, user_id, track_id, artist_id, album_id)
    SELECT h.id, h.played_at, h.ms_played, 'SPOTIFY'::musicprovider, h.user_id, mt.new_id,
           coalesce(ma.new_id, t.artist_id), coalesce(mb.new_id, t.album_id)
      FROM legacy.trackhistory h
      JOIN legacy._map_track mt ON mt.old_id = h.spotify_id
      JOIN public.track t ON t.id = mt.new_id
      LEFT JOIN legacy._map_artist ma ON ma.old_id = h.artist_id
      LEFT JOIN legacy._map_album  mb ON mb.old_id = h.album_id;

    -- Index et clés étrangères de trackhistory créés APRÈS la copie (beaucoup plus rapide ; mêmes définitions que create_all)
    CREATE INDEX ix_trackhistory_album_id ON trackhistory (album_id);
    CREATE INDEX ix_trackhistory_artist_id ON trackhistory (artist_id);
    CREATE INDEX ix_trackhistory_import_batch_id ON trackhistory (import_batch_id);
    CREATE INDEX ix_trackhistory_played_at ON trackhistory (played_at);
    CREATE INDEX ix_trackhistory_provider ON trackhistory (provider);
    CREATE INDEX ix_trackhistory_track_id ON trackhistory (track_id);
    CREATE INDEX ix_trackhistory_user_played_id ON trackhistory (user_id, played_at, id);
    ALTER TABLE trackhistory ADD FOREIGN KEY(user_id) REFERENCES "user" (id) ON DELETE CASCADE;
    ALTER TABLE trackhistory ADD FOREIGN KEY(import_batch_id) REFERENCES importbatch (id) ON DELETE SET NULL;
    ALTER TABLE trackhistory ADD FOREIGN KEY(track_id) REFERENCES track (id);
    ALTER TABLE trackhistory ADD FOREIGN KEY(artist_id) REFERENCES artist (id);
    ALTER TABLE trackhistory ADD FOREIGN KEY(album_id) REFERENCES album (id);

    -- Séquences
    FOREACH tbl IN ARRAY ARRAY['user','useraccount','artist','album','track','trackhistory',
                               'artistmapping','albummapping','trackmapping','mergerequest','createrequest','importbatch'] LOOP
        EXECUTE format(
            'SELECT setval(pg_get_serial_sequence(%L, ''id''), coalesce((SELECT max(id) FROM public.%I), 1), (SELECT max(id) IS NOT NULL FROM public.%I))',
            'public.' || quote_ident(tbl), tbl, tbl);
    END LOOP;

    -- La fonction d'entretien de l'ancien schéma référençait des colonnes disparues : version pour le nouveau schéma
    CREATE OR REPLACE FUNCTION public.repair_track_history() RETURNS integer
        LANGUAGE plpgsql
        AS $fn$
    DECLARE
        rows_updated integer;
    BEGIN
        WITH target_ids AS (
            SELECT id FROM public.trackhistory WHERE artist_id IS NULL OR album_id IS NULL LIMIT 25000
        )
        UPDATE public.trackhistory
        SET artist_id = coalesce(public.trackhistory.artist_id, track.artist_id),
            album_id  = coalesce(public.trackhistory.album_id, track.album_id)
        FROM public.track, target_ids
        WHERE public.trackhistory.id = target_ids.id AND public.trackhistory.track_id = track.id;
        GET DIAGNOSTICS rows_updated = ROW_COUNT;
        RETURN rows_updated;
    END;
    $fn$;

    CREATE TABLE appletrackenrichment (
        track_id INTEGER NOT NULL,
        status VARCHAR NOT NULL,
        PRIMARY KEY (track_id),
        FOREIGN KEY(track_id) REFERENCES track (id) ON DELETE CASCADE
    );

    -- Statistiques fraîches (sinon plans d'exécution médiocres pour les contrôles dans la même transaction)
    ANALYZE public."user"; ANALYZE public.useraccount; ANALYZE public.artist; ANALYZE public.album; ANALYZE public.track;
    ANALYZE public.trackhistory; ANALYZE public.artistmapping; ANALYZE public.albummapping; ANALYZE public.trackmapping;

    -- ============================ CONTRÔLES (attendu / obtenu) ============================
    SELECT count(*) INTO n_derived_artist
      FROM legacy.trackhistory h LEFT JOIN legacy._map_artist m ON m.old_id = h.artist_id WHERE m.new_id IS NULL;
    SELECT count(*) INTO n_derived_album
      FROM legacy.trackhistory h LEFT JOIN legacy._map_album m ON m.old_id = h.album_id WHERE m.new_id IS NULL;

    FOR r IN
        SELECT label, exp, got FROM (
            SELECT 1 AS n, 'user' AS label, (SELECT count(*) FROM legacy."user") AS exp, (SELECT count(*) FROM public."user") AS got
            UNION ALL SELECT 2, 'useraccount (spotify_id non nul)', (SELECT count(*) FROM legacy."user" WHERE spotify_id IS NOT NULL), (SELECT count(*) FROM public.useraccount)
            UNION ALL SELECT 3, 'artist', (SELECT count(*) FROM legacy.artist), (SELECT count(*) FROM public.artist)
            UNION ALL SELECT 4, 'artistmapping', (SELECT count(*) FROM legacy.artist), (SELECT count(*) FROM public.artistmapping)
            UNION ALL SELECT 5, 'album', (SELECT count(*) FROM legacy.album), (SELECT count(*) FROM public.album)
            UNION ALL SELECT 6, 'albummapping', (SELECT count(*) FROM legacy.album), (SELECT count(*) FROM public.albummapping)
            UNION ALL SELECT 7, 'track', (SELECT count(*) FROM legacy.track), (SELECT count(*) FROM public.track)
            UNION ALL SELECT 8, 'trackmapping', (SELECT count(*) FROM legacy.track), (SELECT count(*) FROM public.trackmapping)
            UNION ALL SELECT 9, 'trackhistory', (SELECT count(*) FROM legacy.trackhistory), (SELECT count(*) FROM public.trackhistory)
            UNION ALL SELECT 10, 'somme ms_played', (SELECT coalesce(sum(ms_played),0) FROM legacy.trackhistory), (SELECT coalesce(sum(ms_played),0) FROM public.trackhistory)
            UNION ALL SELECT 11, 'anciennes tables inchangées (somme des comptes)',
                   (before->>'user')::bigint + (before->>'artist')::bigint + (before->>'album')::bigint + (before->>'track')::bigint + (before->>'trackhistory')::bigint,
                   (SELECT count(*) FROM legacy."user") + (SELECT count(*) FROM legacy.artist) + (SELECT count(*) FROM legacy.album)
                   + (SELECT count(*) FROM legacy.track) + (SELECT count(*) FROM legacy.trackhistory)
            UNION ALL SELECT 12, 'écoutes par utilisateur : écarts (nombre ou ms_played)', 0, (
                SELECT count(*) FROM
                    (SELECT user_id, count(*) c, sum(ms_played) s FROM legacy.trackhistory GROUP BY 1) a
                    FULL JOIN (SELECT user_id, count(*) c, sum(ms_played) s FROM public.trackhistory GROUP BY 1) b ON a.user_id = b.user_id
                    WHERE a.c IS DISTINCT FROM b.c OR a.s IS DISTINCT FROM b.s)
            UNION ALL SELECT 13, 'utilisateurs dont les champs diffèrent (email, nom, slug, bio, perms, session)', 0, (
                SELECT count(*) FROM legacy."user" l JOIN public."user" u ON u.id = l.id
                 WHERE u.email IS DISTINCT FROM l.email OR u.display_name IS DISTINCT FROM l.display_name
                    OR u.slug IS DISTINCT FROM l.slug OR u.bio IS DISTINCT FROM l.bio
                    OR u.password_hash IS DISTINCT FROM l.password_hash OR u.session_id IS DISTINCT FROM l.session_id
                    OR u.perms::jsonb IS DISTINCT FROM l.perms OR u.isadmin)
            UNION ALL SELECT 14, 'comptes Spotify dont les champs diffèrent', 0, (
                SELECT count(*) FROM legacy."user" l LEFT JOIN public.useraccount a ON a.user_id = l.id
                 WHERE l.spotify_id IS NOT NULL AND (a.id IS NULL OR a.provider <> 'SPOTIFY' OR a.provider_user_id IS DISTINCT FROM l.spotify_id
                       OR a.provider_email IS DISTINCT FROM l.spotify_email OR a.access_token IS DISTINCT FROM l.access_token
                       OR a.refresh_token IS DISTINCT FROM l.refresh_token OR a.expires_at IS DISTINCT FROM l.expires_at))
            UNION ALL SELECT 15, 'écoutes orphelines (titre ou utilisateur absent)', 0, (
                SELECT count(*) FROM public.trackhistory h
                  LEFT JOIN public.track t ON t.id = h.track_id LEFT JOIN public."user" u ON u.id = h.user_id
                 WHERE t.id IS NULL OR u.id IS NULL)
            UNION ALL SELECT 16, 'écoutes dont le titre ne correspond pas à l''ancien spotify_id', 0, (
                SELECT count(*) FROM public.trackhistory h JOIN legacy.trackhistory lh ON lh.id = h.id
                  LEFT JOIN public.trackmapping tm ON tm.track_id = h.track_id AND tm.provider = 'SPOTIFY' AND tm.provider_id = lh.spotify_id
                 WHERE tm.id IS NULL)
            UNION ALL SELECT 17, 'écoutes dont artist_id est incorrect (attendu : remappé, sinon artiste du titre)', 0, (
                SELECT count(*) FROM public.trackhistory h
                  JOIN legacy.trackhistory lh ON lh.id = h.id
                  JOIN public.track t ON t.id = h.track_id
                  LEFT JOIN public.artistmapping m ON m.provider = 'SPOTIFY' AND m.provider_id = lh.artist_id
                 WHERE h.artist_id IS NULL OR h.artist_id IS DISTINCT FROM coalesce(m.artist_id, t.artist_id))
            UNION ALL SELECT 18, 'écoutes dont album_id est incorrect (attendu : remappé, sinon album du titre)', 0, (
                SELECT count(*) FROM public.trackhistory h
                  JOIN legacy.trackhistory lh ON lh.id = h.id
                  JOIN public.track t ON t.id = h.track_id
                  LEFT JOIN public.albummapping m ON m.provider = 'SPOTIFY' AND m.provider_id = lh.album_id
                 WHERE h.album_id IS NULL OR h.album_id IS DISTINCT FROM coalesce(m.album_id, t.album_id))
            UNION ALL SELECT 19, 'titres dont artist/album ne correspondent pas', 0, (
                SELECT count(*) FROM public.track t
                  JOIN public.trackmapping tm ON tm.track_id = t.id
                  JOIN legacy.track lt ON lt.spotify_id = tm.provider_id
                  LEFT JOIN public.artistmapping ma ON ma.artist_id = t.artist_id AND ma.provider_id = lt.artist_id
                  LEFT JOIN public.albummapping mb ON mb.album_id = t.album_id AND mb.provider_id = lt.album_id
                 WHERE ma.id IS NULL OR mb.id IS NULL OR t.title IS DISTINCT FROM lt.title OR t.duration_ms IS DISTINCT FROM lt.duration_ms)
            UNION ALL SELECT 20, 'albums dont l''artiste ne correspond pas', 0, (
                SELECT count(*) FROM public.album a
                  JOIN public.albummapping am ON am.album_id = a.id
                  JOIN legacy.album la ON la.spotify_id = am.provider_id
                  LEFT JOIN public.artistmapping m ON m.artist_id = a.artist_id AND m.provider_id = la.artist_id
                 WHERE m.id IS NULL OR a.name IS DISTINCT FROM la.name)
            UNION ALL SELECT 21, 'mappings dupliqués ou hors SPOTIFY (artist+album+track)', 0, (
                SELECT (SELECT count(*) - count(DISTINCT (provider, provider_id)) FROM public.artistmapping)
                     + (SELECT count(*) - count(DISTINCT (provider, provider_id)) FROM public.albummapping)
                     + (SELECT count(*) - count(DISTINCT (provider, provider_id)) FROM public.trackmapping)
                     + (SELECT count(*) FROM public.artistmapping WHERE provider <> 'SPOTIFY')
                     + (SELECT count(*) FROM public.albummapping WHERE provider <> 'SPOTIFY')
                     + (SELECT count(*) FROM public.trackmapping WHERE provider <> 'SPOTIFY'))
            UNION ALL SELECT 22, 'ids user / trackhistory : max identique', (
                SELECT coalesce((SELECT max(id) FROM legacy."user"),0) + coalesce((SELECT max(id) FROM legacy.trackhistory),0)),
                (SELECT coalesce((SELECT max(id) FROM public."user"),0) + coalesce((SELECT max(id) FROM public.trackhistory),0))
            UNION ALL SELECT 23, 'séquences en retard sur max(id) (user, trackhistory, artist, album, track)', 0, (
                SELECT (CASE WHEN (SELECT last_value FROM public.user_id_seq) < coalesce((SELECT max(id) FROM public."user"),1) THEN 1 ELSE 0 END)
                     + (CASE WHEN (SELECT last_value FROM public.trackhistory_id_seq) < coalesce((SELECT max(id) FROM public.trackhistory),1) THEN 1 ELSE 0 END)
                     + (CASE WHEN (SELECT last_value FROM public.artist_id_seq) < coalesce((SELECT max(id) FROM public.artist),1) THEN 1 ELSE 0 END)
                     + (CASE WHEN (SELECT last_value FROM public.album_id_seq) < coalesce((SELECT max(id) FROM public.album),1) THEN 1 ELSE 0 END)
                     + (CASE WHEN (SELECT last_value FROM public.track_id_seq) < coalesce((SELECT max(id) FROM public.track),1) THEN 1 ELSE 0 END))
        ) q ORDER BY n
    LOOP
        lines := lines || format(E'\n  [%s] %s : attendu %s / obtenu %s', CASE WHEN r.exp = r.got THEN 'OK' ELSE 'ECART' END, r.label, r.exp, r.got);
        IF r.exp <> r.got THEN
            errs := errs || E'\n  - ' || r.label || format(' (attendu %s, obtenu %s)', r.exp, r.got);
        END IF;
    END LOOP;

    IF errs <> '' THEN
        RAISE EXCEPTION E'Contrôles en écart, TOUT est annulé (rien n''a été modifié) :%\n\nDétail :%', errs, lines;
    END IF;

    after := jsonb_build_object(
        'user', (SELECT count(*) FROM public."user"), 'useraccount', (SELECT count(*) FROM public.useraccount),
        'artist', (SELECT count(*) FROM public.artist), 'album', (SELECT count(*) FROM public.album),
        'track', (SELECT count(*) FROM public.track), 'trackhistory', (SELECT count(*) FROM public.trackhistory),
        'ms_played', (SELECT coalesce(sum(ms_played), 0) FROM public.trackhistory));

    report := format(E'avant (ancien schéma) = %s\n  après (nouveau schéma) = %s\n  écoutes dont artist_id dérivé du titre (NULL/orphelin) = %s, album_id = %s\n  contrôles :%s\n  durée = %s',
                     before, after, n_derived_artist, n_derived_album, lines, clock_timestamp() - t0);

    IF dry_run THEN
        RAISE EXCEPTION E'DRY RUN OK — aucun changement. Rapport :\n  %', report;
    ELSE
        RAISE NOTICE E'MIGRATION APPLIQUÉE. Rapport :\n  %', report;
    END IF;
END
$mig$;
