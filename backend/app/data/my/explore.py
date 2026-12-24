from calendar import monthrange
from datetime import date, datetime, time, timedelta, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import and_, case, func, literal, or_, union_all
from sqlalchemy.orm import aliased
from sqlmodel import Session, select

from app.auth.utils.auth_utils import get_current_user_id
from app.database import get_session
from app.models import Album, Artist, MusicProvider, Track, TrackHistory, User
from app.utils.user_time import day_bounds_utc, day_start_utc, local_date


router = APIRouter()
UserId = Annotated[int, Depends(get_current_user_id)]
Database = Annotated[Session, Depends(get_session)]
PAGE_SIZE = 40


def day_bounds(start: date, end: date):
    """Jours locaux de l'utilisateur [start, end], en bornes UTC [début, fin[."""
    if start > end or end == date.max:
        raise HTTPException(422, "Période invalide")
    return day_bounds_utc(start, end)


def _play_rows():
    return (select(TrackHistory.id, TrackHistory.played_at, TrackHistory.ms_played, TrackHistory.provider,
                   Track.id.label("track_id"), Track.title, Artist.id.label("artist_id"), Artist.name.label("artist"),
                   Album.id.label("album_id"), Album.name.label("album"))
            .select_from(TrackHistory).join(Track, Track.id == TrackHistory.track_id)
            .outerjoin(Artist, Artist.id == func.coalesce(TrackHistory.artist_id, Track.artist_id))
            .outerjoin(Album, Album.id == func.coalesce(TrackHistory.album_id, Track.album_id)))


def _play_dict(row):
    return {"id": row.id, "played_at": row.played_at.replace(tzinfo=timezone.utc), "ms_played": row.ms_played,
            "provider": row.provider, "track": {"id": row.track_id, "name": row.title},
            "artist": {"id": row.artist_id, "name": row.artist} if row.artist_id is not None else None,
            "album": {"id": row.album_id, "name": row.album} if row.album_id is not None else None}


@router.get("/journal")
def journal(user_id: UserId, db: Database, month: date, start: date | None = None, end: date | None = None,
            track: Annotated[str, Query(max_length=100)] = "", artist: Annotated[str, Query(max_length=100)] = "",
            album: Annotated[str, Query(max_length=100)] = "", provider: MusicProvider | None = None,
            before: Annotated[int | None, Query(gt=0)] = None):
    first = month.replace(day=1)
    last = first.replace(day=monthrange(first.year, first.month)[1])
    month_start, month_end = day_bounds(first, last)
    filters = [TrackHistory.user_id == user_id]
    if track.strip():
        filters.append(Track.title.icontains(track.strip(), autoescape=True))
    if artist.strip():
        filters.append(Artist.name.icontains(artist.strip(), autoescape=True))
    if album.strip():
        filters.append(Album.name.icontains(album.strip(), autoescape=True))
    if provider:
        filters.append(TrackHistory.provider == provider)

    day = local_date(TrackHistory.played_at)
    calendar = db.exec(_play_rows().with_only_columns(day, func.count(), maintain_column_froms=True)
                       .where(*filters, TrackHistory.played_at >= month_start, TrackHistory.played_at < month_end)
                       .group_by(day)).all()
    if start and end and start > end:
        raise HTTPException(422, "Période invalide")
    if start:
        filters.append(TrackHistory.played_at >= day_start_utc(start))
    if end:
        filters.append(TrackHistory.played_at < day_bounds(end, end)[1])
    if before:
        cursor = db.exec(select(TrackHistory.played_at).where(TrackHistory.id == before, TrackHistory.user_id == user_id)).first()
        if cursor is None:
            raise HTTPException(404, "Écoute introuvable")
        filters.append(or_(TrackHistory.played_at < cursor, and_(TrackHistory.played_at == cursor, TrackHistory.id < before)))

    rows = db.exec(_play_rows().where(*filters).order_by(TrackHistory.played_at.desc(), TrackHistory.id.desc())
                   .limit(PAGE_SIZE + 1)).all()
    return {"calendar": {str(day): count for day, count in calendar},
            "plays": [_play_dict(row) for row in rows[:PAGE_SIZE]],
            "next_cursor": rows[PAGE_SIZE - 1].id if len(rows) > PAGE_SIZE else None}


SEARCH_LIMIT = 5


@router.get("/search")
def search_library(user_id: UserId, db: Database, q: Annotated[str, Query(min_length=2, max_length=100)]):
    """
    Titres, artistes et albums écoutés par l'utilisateur dont le nom contient `q`, les plus écoutés d'abord,
    avec image (pochette ou photo), artiste principal (titres et albums) et nombre d'écoutes.
    Puis les autres utilisateurs au profil public dont le nom ou l'identifiant contient `q` (type « user »).
    """
    term = q.strip()
    if len(term) < 2:
        return []
    plays = func.count(TrackHistory.id).label("plays")
    owner = aliased(Artist)
    cover = aliased(Album)
    queries = {
        "track": select(Track.id, Track.title, cover.image_url, owner.name, plays)
        .select_from(TrackHistory).join(Track, Track.id == TrackHistory.track_id)
        .outerjoin(cover, cover.id == Track.album_id).outerjoin(owner, owner.id == Track.artist_id)
        .where(Track.title.icontains(term, autoescape=True))
        .group_by(Track.id, Track.title, cover.image_url, owner.name),
        "artist": select(Artist.id, Artist.name, Artist.image_url, literal(None).label("artist"), plays)
        .select_from(TrackHistory).join(Artist, Artist.id == TrackHistory.artist_id)
        .where(Artist.name.icontains(term, autoescape=True))
        .group_by(Artist.id, Artist.name, Artist.image_url),
        "album": select(Album.id, Album.name, Album.image_url, owner.name, plays)
        .select_from(TrackHistory).join(Album, Album.id == TrackHistory.album_id)
        .outerjoin(owner, owner.id == Album.artist_id)
        .where(Album.name.icontains(term, autoescape=True))
        .group_by(Album.id, Album.name, Album.image_url, owner.name),
    }
    results = []
    for kind, query in queries.items():
        rows = db.exec(query.where(TrackHistory.user_id == user_id)
                       .order_by(plays.desc(), func.lower(query.selected_columns[1]), query.selected_columns[0])
                       .limit(SEARCH_LIMIT)).all()
        results.extend({"id": item_id, "name": name, "type": kind, "image": image, "artist": artist, "plays": count}
                       for item_id, name, image, artist, count in rows)
    return results + _search_users(user_id, db, term)


def _search_users(user_id: int, db, term: str):
    """
    Autres utilisateurs au profil public dont le nom ou l'identifiant contient `term`, pour visiter leur profil.
    Seuls le nom, la photo et l'identifiant public sont renvoyés (jamais l'email).
    """
    rows = db.exec(select(User.id, User.display_name, User.avatar_url, User.slug, User.perms)
                   .where(User.id != user_id, or_(User.display_name.icontains(term, autoescape=True),
                                                  User.slug.icontains(term, autoescape=True)))
                   .order_by(func.lower(User.display_name), User.id).limit(SEARCH_LIMIT * 10)).all()
    # Profil privé (perms.profile à false) : absent des résultats ; filtré ici, le JSON n'étant pas requêtable partout pareil
    public = [row for row in rows if (row.perms or {}).get("profile", True)]
    lowered = term.lower()
    # Noms qui commencent par le texte cherché d'abord
    public.sort(key=lambda row: not (row.display_name or "").lower().startswith(lowered))
    return [{"id": row.id, "name": row.display_name, "type": "user", "image": row.avatar_url, "slug": row.slug}
            for row in public[:SEARCH_LIMIT]]


@router.get("/compare")
def compare(user_id: UserId, db: Database, start_a: date, end_a: date, start_b: date, end_b: date):
    a_start, a_end = day_bounds(start_a, end_a)
    b_start, b_end = day_bounds(start_b, end_b)
    if max((end_a - start_a).days, (end_b - start_b).days) >= 3660:
        raise HTTPException(422, "Chaque période doit durer au maximum 3 660 jours")
    in_a = and_(TrackHistory.played_at >= a_start, TrackHistory.played_at < a_end)
    in_b = and_(TrackHistory.played_at >= b_start, TrackHistory.played_at < b_end)
    filters = [TrackHistory.user_id == user_id, or_(in_a, in_b)]
    day = local_date(TrackHistory.played_at)
    rows = db.exec(select(day, func.sum(TrackHistory.ms_played), func.count()).where(*filters).group_by(day)).all()
    days = {str(day): (ms, count) for day, ms, count in rows}

    def series(start, end):
        return [{"date": key, "ms": days.get(key, (0, 0))[0], "plays": days.get(key, (0, 0))[1]}
                for index in range((end - start).days + 1) if (key := (start + timedelta(days=index)).isoformat())]

    plays_a = func.sum(case((in_a, 1), else_=0))
    plays_b = func.sum(case((in_b, 1), else_=0))
    delta = plays_b - plays_a
    artist_id = func.coalesce(TrackHistory.artist_id, Track.artist_id)
    album_id = func.coalesce(TrackHistory.album_id, Track.album_id)
    entities = {"tracks": Track.id, "albums": album_id, "artists": artist_id}
    history = select().select_from(TrackHistory).join(Track, Track.id == TrackHistory.track_id).where(*filters)
    distinct_counts = db.exec(history.with_only_columns(*[
        func.count(func.distinct(case((period, entity))))
        for period in (in_a, in_b) for entity in entities.values()
    ])).one()

    def discovery_counts(kind, entity):
        first_plays = (select(func.min(TrackHistory.played_at).label("first_play"))
                       .select_from(TrackHistory).join(Track, Track.id == TrackHistory.track_id)
                       .where(TrackHistory.user_id == user_id, TrackHistory.played_at < max(a_end, b_end),
                              entity.is_not(None))
                       .group_by(entity).subquery())
        first_play = first_plays.c.first_play
        return select(
            literal(kind),
            func.count(case((and_(first_play >= a_start, first_play < a_end), 1))),
            func.count(case((and_(first_play >= b_start, first_play < b_end), 1))),
        )

    discoveries = {"a": {}, "b": {}}
    for kind, count_a, count_b in db.exec(union_all(*[
        discovery_counts(kind, entity) for kind, entity in entities.items()
    ])):
        discoveries["a"][kind] = count_a
        discoveries["b"][kind] = count_b

    def changes(model, name, entity_id, with_artist=False, with_album=False):
        ranking = (history.join(model, model.id == entity_id) if model is not Track else history)
        columns = [model.id.label("id"), name.label("name"), plays_a.label("a"), plays_b.label("b"), delta.label("delta")]
        groups = [model.id, name]
        if model is not Track:
            # Photo de l'artiste ou pochette de l'album (celle d'un titre vient de son album, plus bas)
            columns.append(model.image_url.label("image"))
            groups.append(model.image_url)
        if with_artist:
            # Artiste principal du titre ou de l'album, pour distinguer deux éléments homonymes
            owner = aliased(Artist)
            ranking = ranking.outerjoin(owner, owner.id == model.artist_id)
            columns += [owner.id.label("artist_id"), owner.name.label("artist")]
            groups += [owner.id, owner.name]
        if with_album:
            # Album du titre, affiché à côté de l'artiste
            record = aliased(Album)
            ranking = ranking.outerjoin(record, record.id == model.album_id)
            columns += [record.id.label("album_id"), record.name.label("album"), record.image_url.label("image")]
            groups += [record.id, record.name, record.image_url]
        counts = (ranking.with_only_columns(*columns).group_by(*groups).having(delta != 0).subquery())
        position = func.row_number().over(
            partition_by=counts.c.delta > 0,
            order_by=(func.abs(counts.c.delta).desc(), counts.c.id),
        ).label("position")
        ranked = select(*counts.c, position).subquery()
        query = select(*ranked.c).where(ranked.c.position <= 5).order_by(ranked.c.position)
        results = {"up": [], "down": []}
        for row in db.exec(query):
            item = {"id": row.id, "name": row.name, "a": row.a, "b": row.b, "delta": row.delta, "image": row.image}
            if with_artist: item.update(artist=row.artist, artist_id=row.artist_id)
            if with_album: item.update(album=row.album, album_id=row.album_id)
            results["up" if row.delta > 0 else "down"].append(item)
        return results

    artists = changes(Artist, Artist.name, artist_id)
    return {
        "a": series(start_a, end_a),
        "b": series(start_b, end_b),
        **artists,
        "distinct": {
            "a": dict(zip(entities, distinct_counts[:3])),
            "b": dict(zip(entities, distinct_counts[3:])),
        },
        "discoveries": discoveries,
        "track_changes": changes(Track, Track.title, Track.id, with_artist=True, with_album=True),
        "album_changes": changes(Album, Album.name, album_id, with_artist=True),
    }


def months_before(today: date, months: int) -> date:
    """Même jour `months` mois plus tôt, ramené au dernier jour du mois si besoin (31 août -> 28/29 février)."""
    cutoff_year, cutoff_month = divmod(today.year * 12 + today.month - 1 - months, 12)
    return today.replace(year=cutoff_year, month=cutoff_month + 1,
                         day=min(today.day, monthrange(cutoff_year, cutoff_month + 1)[1]))

