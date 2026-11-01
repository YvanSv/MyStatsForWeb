-- À lancer APRÈS la migration réelle, dans l'éditeur SQL de Neon : exécuter chaque requête séparément
-- (la sélectionner puis « Run »). Lecture seule.

-- 1) Comptes legacy vs public : la colonne ok doit être true partout
SELECT t AS table_name, l AS legacy, p AS public, l = p AS ok FROM (
    SELECT 'user' AS t, (SELECT count(*) FROM legacy."user") AS l, (SELECT count(*) FROM public."user") AS p
    UNION ALL SELECT 'artist (+mapping)', (SELECT count(*) FROM legacy.artist), (SELECT count(*) FROM public.artistmapping)
    UNION ALL SELECT 'album (+mapping)', (SELECT count(*) FROM legacy.album), (SELECT count(*) FROM public.albummapping)
    UNION ALL SELECT 'track (+mapping)', (SELECT count(*) FROM legacy.track), (SELECT count(*) FROM public.trackmapping)
    UNION ALL SELECT 'trackhistory', (SELECT count(*) FROM legacy.trackhistory), (SELECT count(*) FROM public.trackhistory)
    UNION ALL SELECT 'somme ms_played', (SELECT coalesce(sum(ms_played),0) FROM legacy.trackhistory), (SELECT coalesce(sum(ms_played),0) FROM public.trackhistory)
    UNION ALL SELECT 'useraccount (spotify_id non nul)', (SELECT count(*) FROM legacy."user" WHERE spotify_id IS NOT NULL), (SELECT count(*) FROM public.useraccount)
    UNION ALL SELECT 'écoutes sans artist_id ou album_id (attendu 0)', 0, (SELECT count(*) FROM public.trackhistory WHERE artist_id IS NULL OR album_id IS NULL)
) x;

-- 2) Séquences : last_value doit être >= max(id) de la table (sinon les prochains INSERT échoueraient)
SELECT s.sequencename, s.last_value,
       CASE s.sequencename
            WHEN 'user_id_seq' THEN (SELECT max(id) FROM public."user")
            WHEN 'trackhistory_id_seq' THEN (SELECT max(id) FROM public.trackhistory)
            WHEN 'artist_id_seq' THEN (SELECT max(id) FROM public.artist)
            WHEN 'album_id_seq' THEN (SELECT max(id) FROM public.album)
            WHEN 'track_id_seq' THEN (SELECT max(id) FROM public.track)
            WHEN 'useraccount_id_seq' THEN (SELECT max(id) FROM public.useraccount)
            WHEN 'artistmapping_id_seq' THEN (SELECT max(id) FROM public.artistmapping)
            WHEN 'albummapping_id_seq' THEN (SELECT max(id) FROM public.albummapping)
            WHEN 'trackmapping_id_seq' THEN (SELECT max(id) FROM public.trackmapping)
       END AS max_id
FROM pg_sequences s WHERE s.schemaname = 'public' ORDER BY 1;

-- 3) Échantillon : dernières écoutes avec leurs noms (lien historique -> titre -> artiste/album)
SELECT h.id, u.display_name, h.played_at, t.title, a.name AS artist, al.name AS album, h.provider
FROM public.trackhistory h
JOIN public."user" u ON u.id = h.user_id
JOIN public.track t ON t.id = h.track_id
JOIN public.artist a ON a.id = h.artist_id
JOIN public.album al ON al.id = h.album_id
ORDER BY h.played_at DESC LIMIT 10;

-- 4) Comptes par utilisateur, ancien vs nouveau (diff doit valoir 0)
SELECT u.id, u.display_name,
       (SELECT count(*) FROM legacy.trackhistory WHERE user_id = u.id) AS ecoutes_legacy,
       (SELECT count(*) FROM public.trackhistory WHERE user_id = u.id) AS ecoutes_public,
       (SELECT count(*) FROM public.useraccount WHERE user_id = u.id) AS comptes_externes
FROM public."user" u ORDER BY u.id;
