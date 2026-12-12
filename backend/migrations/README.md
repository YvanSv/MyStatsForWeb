# Migration vers le schéma multi-provider

Convertit l'ancien schéma (`artist/album/track` avec `spotify_id` texte, tokens Spotify dans `user`) vers le nouveau
(ids entiers, tables `*mapping`, `useraccount`, `trackhistory.provider/track_id`, `user.isadmin`) **en conservant les données**.
Tout se fait dans une transaction ; les anciennes tables sont déplacées dans le schéma `legacy` (rien n'est supprimé).

## Base déjà multi-provider

La migration `v20261212_history` ajoute les lots d’import, leur lien facultatif avec les écoutes
et l’index de parcours par utilisateur et par date. L’API l’applique au démarrage et conserve les écoutes existantes.
Sur un grand historique, exécuter `python -m migrations.v20261212_history` depuis `backend/` avec le même
`DATABASE_URL` avant le redémarrage, pendant une fenêtre de maintenance. La création de l’index peut bloquer
les écritures le temps de son exécution.

Les tests PostgreSQL (`pytest tests/test_history_postgres.py`) utilisent `MYSTATS_TEST_POSTGRES_URL` et
créent une base temporaire par test. L’utilisateur PostgreSQL de cette instance de test doit pouvoir créer des bases.

## Procédure avec Neon (console web uniquement, sans rien exécuter en local)

Tout se fait dans la console Neon > *SQL Editor*, avec un seul script : `neon_multi_provider.sql`
(une seule instruction `DO`, donc atomique : tout passe ou rien ne change).

1. **Sauvegarde** : console Neon > *Branches* > *Create branch* depuis la branche principale (état actuel, instantané). Suspendre le service web (Render) pour qu'il n'écrive plus.
2. **Essai à blanc** : ouvrir *SQL Editor* sur la branche principale, coller tout le contenu de `neon_multi_provider.sql` (`dry_run := true` par défaut) et lancer. Résultat attendu : une **erreur** `DRY RUN OK — aucun changement. Rapport : ...` avec les comptes avant/après et les contrôles (tous `[OK]`). C'est voulu : cela annule tout. Une autre erreur (préconditions, contrôle en écart) liste précisément le problème : rien n'a été modifié, la transmettre.
3. **Migration réelle** : dans le script, remplacer `dry_run boolean := true;` par `false` et relancer. Un message `MIGRATION APPLIQUÉE` apparaît (les anciennes tables restent dans le schéma `legacy`).
4. **Vérifier** : exécuter les requêtes de `neon_verify.sql` une par une (comptes, séquences, échantillon).
5. **Redéployer** le backend avec le nouveau code (même `DATABASE_URL`) et vérifier connexion, profil, stats.
6. **Rollback** : *Branches* > restaurer la branche de sauvegarde (*Restore*), ou le bloc SQL ci-dessous (« Retour arrière ») tant que le nouveau code n'a pas écrit de données (sinon ces écritures sont perdues).

Notes : le script fait peu de choses ligne à ligne (SQL ensembliste ; ~3 s pour 200 000 écoutes en test local, quelques dizaines de secondes au pire sur Neon). Les écoutes dont `artist_id`/`album_id` étaient NULL ou orphelins reçoivent ceux de leur titre ; `user.perms` jsonb est converti en json ; `repair_track_history()` est recréée pour le nouveau schéma. Les tables `legacy._map_*` (ancien id texte -> nouvel id) sont conservées. Si l'éditeur Neon coupe l'exécution (délai), relancer sur la branche de répétition ; rien n'est appliqué tant que l'instruction n'a pas fini.

### Retour arrière (SQL Editor, après une migration réelle)

```sql
DO $rb$
BEGIN
    DROP TABLE public.trackhistory, public.trackmapping, public.albummapping, public.artistmapping,
               public.useraccount, public.track, public.album, public.artist, public."user",
               public.mergerequest, public.createrequest CASCADE;
    DROP TABLE IF EXISTS public.importbatch;
    DROP TABLE IF EXISTS public.appletrackenrichment;
    DROP TYPE IF EXISTS public.musicprovider, public.mergeentitytype, public.mergestatus;
    DROP TABLE legacy._map_artist, legacy._map_album, legacy._map_track;
    ALTER TABLE legacy."user" SET SCHEMA public;  ALTER TABLE legacy.artist SET SCHEMA public;
    ALTER TABLE legacy.album SET SCHEMA public;   ALTER TABLE legacy.track SET SCHEMA public;
    ALTER TABLE legacy.trackhistory SET SCHEMA public;
    DROP SCHEMA legacy;
    CREATE OR REPLACE FUNCTION public.repair_track_history() RETURNS integer LANGUAGE plpgsql AS $fn$
    DECLARE rows_updated integer;
    BEGIN
        WITH target_ids AS (SELECT id FROM trackhistory WHERE artist_id IS NULL OR album_id IS NULL LIMIT 25000)
        UPDATE trackhistory SET artist_id = track.artist_id, album_id = track.album_id
        FROM track, target_ids WHERE trackhistory.id = target_ids.id AND trackhistory.spotify_id = track.spotify_id;
        GET DIAGNOSTICS rows_updated = ROW_COUNT;
        RETURN rows_updated;
    END;
    $fn$;
END
$rb$;
```

(Le bloc remet aussi la version d'origine de `repair_track_history()`.)

## Procédure générique (Render ou autre hébergeur)

Utiliser l'URL **externe** de la base Render (Dashboard > base > Connections > External Database URL). Ne jamais la committer.

```bash
export URL_EXTERNE='postgresql://user:motdepasse@host.oregon-postgres.render.com/db'   # (shell seulement)
```

1. **Vérifier le schéma réel** (lecture seule) : `psql "$URL_EXTERNE" -f migrations/inspect_schema.sql > schema.txt`, puis le transmettre.
2. **Sauvegarde** (obligatoire) : `pg_dump "$URL_EXTERNE" --no-owner --format=custom -f sauvegarde_avant_migration.dump`
3. **Suspendre le service web** sur Render (Suspend), pour qu'aucune écriture n'ait lieu pendant la migration.
4. Depuis `backend/` (venv activé, `psycopg` installé), **essai à blanc** (ROLLBACK à la fin) :
   `DATABASE_URL="$URL_EXTERNE" python -m migrations.multi_provider --dry-run`
   Tous les contrôles doivent afficher `OK`.
5. **Migration réelle** : `DATABASE_URL="$URL_EXTERNE" python -m migrations.multi_provider`
   (si l'URL est de la forme `postgresql://`, le pilote par défaut est psycopg2 ; `postgresql+psycopg://` pour psycopg v3).
6. **Redéployer / réactiver** le service ; vérifier le démarrage (plus d'erreur `create_all`), la connexion, un profil, les stats.
7. Les données restent aussi dans `legacy` tant que vous n'avez pas validé.

## Rollback

Avant redéploiement du nouveau code, ou si la migration est mauvaise : restaurer le dump, ou remettre les anciennes tables :

```sql
BEGIN;
DROP TABLE public.trackhistory, public.trackmapping, public.albummapping, public.artistmapping,
           public.useraccount, public.track, public.album, public.artist, public."user",
           public.mergerequest, public.createrequest CASCADE;
DROP TABLE IF EXISTS public.importbatch;
DROP TABLE IF EXISTS public.appletrackenrichment;
DROP TYPE IF EXISTS public.musicprovider, public.mergeentitytype, public.mergestatus;
ALTER TABLE legacy."user" SET SCHEMA public;  ALTER TABLE legacy.artist SET SCHEMA public;
ALTER TABLE legacy.album SET SCHEMA public;   ALTER TABLE legacy.track SET SCHEMA public;
ALTER TABLE legacy.trackhistory SET SCHEMA public;
DROP SCHEMA legacy;
COMMIT;
```

## Nettoyage

Une fois tout validé (plusieurs jours) : `DROP SCHEMA legacy CASCADE;`

## Limites

- `user.last_spotify_sync` n'existe plus dans le nouveau modèle : valeur non conservée (reste dans `legacy`).
- Nouveaux ids artistes/albums/titres : numérotés par ordre alphabétique de l'ancien `spotify_id` ; ids `user` et `trackhistory` conservés.
- Le script refuse de tourner si le schéma n'est pas exactement l'ancien (diff affiché), si `legacy` existe, ou si la base est déjà migrée.
