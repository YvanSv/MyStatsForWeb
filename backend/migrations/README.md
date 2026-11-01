# Migration vers le schéma multi-provider

Convertit l'ancien schéma (`artist/album/track` avec `spotify_id` texte, tokens Spotify dans `user`) vers le nouveau
(ids entiers, tables `*mapping`, `useraccount`, `trackhistory.provider/track_id`, `user.isadmin`) **en conservant les données**.
Tout se fait dans une transaction ; les anciennes tables sont déplacées dans le schéma `legacy` (rien n'est supprimé).

## Procédure avec Neon (hébergeur actuel de la base)

Le script est indépendant de l'hébergeur ; voici la procédure adaptée à Neon.

1. **Utiliser la connexion DIRECTE**, pas la connexion « pooled » : dans la console Neon > *Connect*, désactiver « Connection pooling » (l'hôte ne contient alors pas `-pooler`). Le pooler (pgbouncer) ne convient pas aux migrations (DDL, verrous, tables temporaires).
   ```bash
   export URL_NEON='postgresql://user:motdepasse@ep-xxxx.region.aws.neon.tech/neondb?sslmode=require'   # shell seulement, jamais committée
   ```
2. **Vérifier le schéma réel** (lecture seule) : `psql "$URL_NEON" -f migrations/inspect_schema.sql > schema.txt`, et le transmettre : le script refuse de tourner si le schéma de la base diffère de l'ancien schéma attendu.
3. **Sauvegarde instantanée avec une branche Neon** (console > *Branches* > *Create branch* depuis la branche principale, état actuel) : copie complète en quelques secondes, sans frais de stockage notable. En complément (facultatif) : `pg_dump "$URL_NEON" --no-owner --format=custom -f sauvegarde_avant_migration.dump`.
4. **Répétition générale sur la branche** : copier l'URL directe de la branche de sauvegarde, puis
   `DATABASE_URL="$URL_BRANCHE" python -m migrations.multi_provider` (migration réelle sur la COPIE), et démarrer le backend dessus pour vérifier (`uvicorn app.main:app` avec cette `DATABASE_URL`). Si tout va bien :
5. **Suspendre le service web** (Render), lancer `--dry-run` puis la migration réelle sur la branche principale :
   `DATABASE_URL="$URL_NEON" python -m migrations.multi_provider --dry-run`, puis la même commande sans `--dry-run`.
6. **Redéployer** le backend avec `DATABASE_URL` = URL Neon (la connexion *pooled* est possible pour l'application elle-même, `sslmode=require` obligatoire).
7. **Rollback** : *Branches* > restaurer la branche de sauvegarde (*Restore*) ou utiliser le bloc SQL ci-dessous.

Remarque : Neon met la base en veille après inactivité ; la première connexion peut prendre quelques secondes.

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
