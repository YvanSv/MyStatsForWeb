-- LECTURE SEULE : à lancer sur la base de production, connexion directe (psql "$URL_DIRECTE" -f migrations/inspect_schema.sql) et à me renvoyer la sortie.
-- Aucune donnée personnelle n'est affichée (colonnes, types, index, comptes).

\echo '== Schémas et tables =='
SELECT table_schema, table_name, table_type FROM information_schema.tables
WHERE table_schema NOT IN ('pg_catalog','information_schema') ORDER BY 1,2;

\echo '== Colonnes =='
SELECT table_schema, table_name, ordinal_position AS pos, column_name, data_type, character_maximum_length AS len, is_nullable AS nullable
FROM information_schema.columns
WHERE table_schema NOT IN ('pg_catalog','information_schema') ORDER BY 1,2,3;

\echo '== Contraintes (PK, FK, UNIQUE) =='
SELECT conrelid::regclass AS table_name, conname, contype, pg_get_constraintdef(oid) AS definition
FROM pg_constraint WHERE connamespace NOT IN ('pg_catalog'::regnamespace, 'information_schema'::regnamespace) ORDER BY 1,2;

\echo '== Index =='
SELECT schemaname, tablename, indexname, indexdef FROM pg_indexes
WHERE schemaname NOT IN ('pg_catalog','information_schema') ORDER BY 1,2,3;

\echo '== Types enum existants =='
SELECT n.nspname, t.typname, string_agg(e.enumlabel, ',' ORDER BY e.enumsortorder) AS labels
FROM pg_type t JOIN pg_enum e ON e.enumtypid = t.oid JOIN pg_namespace n ON n.oid = t.typnamespace GROUP BY 1,2;

\echo '== Nombre de lignes (exact) =='
SELECT 'user' AS tbl, count(*) FROM public."user"
UNION ALL SELECT 'artist', count(*) FROM public.artist
UNION ALL SELECT 'album', count(*) FROM public.album
UNION ALL SELECT 'track', count(*) FROM public.track
UNION ALL SELECT 'trackhistory', count(*) FROM public.trackhistory;

\echo '== Estimation pour toute autre table (pg_stat) =='
SELECT schemaname, relname, n_live_tup FROM pg_stat_user_tables ORDER BY 1,2;

\echo '== Taille de la base =='
SELECT pg_size_pretty(pg_database_size(current_database()));

\echo '== Anomalies éventuelles de l ancien schéma =='
SELECT count(*) AS history_sans_track FROM public.trackhistory h LEFT JOIN public.track t ON t.spotify_id = h.spotify_id WHERE t.spotify_id IS NULL;
SELECT count(*) AS album_sans_artist FROM public.album a LEFT JOIN public.artist r ON r.spotify_id = a.artist_id WHERE r.spotify_id IS NULL;
