from calendar import monthrange
from datetime import date, datetime, time, timedelta, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import and_, case, func, literal, or_, union_all
from sqlalchemy.orm import aliased
from sqlmodel import Session, select

from app.auth.utils.auth_utils import get_current_user_id
from app.database import get_session
from app.models import Album, Artist, MusicProvider, Track, TrackHistory

from .spotify_availability import listens_only_on_spotify, song_key, songs_played_since, spotify_ids, unplayable_spotify_ids

router = APIRouter()
UserId = Annotated[int, Depends(get_current_user_id)]
Database = Annotated[Session, Depends(get_session)]
PAGE_SIZE = 40


def day_bounds(start: date, end: date):
    if start > end or end == date.max:
        raise HTTPException(422, "Période invalide")
    return datetime.combine(start, time.min), datetime.combine(end + timedelta(days=1), time.min)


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

    day = func.date(TrackHistory.played_at)
    calendar = db.exec(_play_rows().with_only_columns(day, func.count(), maintain_column_froms=True)
                       .where(*filters, TrackHistory.played_at >= month_start, TrackHistory.played_at < month_end)
                       .group_by(day)).all()
    if start and end and start > end:
        raise HTTPException(422, "Période invalide")
    if start:
        filters.append(TrackHistory.played_at >= datetime.combine(start, time.min))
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


@router.get("/search")
def search_library(user_id: UserId, db: Database, q: Annotated[str, Query(min_length=2, max_length=100)]):
    results = []
    if len(q.strip()) < 2:
        return results
    for model, name, history_id, kind in (
        (Track, Track.title, TrackHistory.track_id, "track"),
        (Artist, Artist.name, TrackHistory.artist_id, "artist"),
        (Album, Album.name, TrackHistory.album_id, "album"),
    ):
        owned = select(TrackHistory.id).where(TrackHistory.user_id == user_id, history_id == model.id).exists()
        rows = db.exec(select(model.id, name).where(name.icontains(q.strip(), autoescape=True), owned)
                       .order_by(func.lower(name), model.id).limit(6)).all()
        results.extend({"id": item_id, "name": title, "type": kind} for item_id, title in rows)
    return results


@router.get("/compare")
def compare(user_id: UserId, db: Database, start_a: date, end_a: date, start_b: date, end_b: date):
    a_start, a_end = day_bounds(start_a, end_a)
    b_start, b_end = day_bounds(start_b, end_b)
    if max((end_a - start_a).days, (end_b - start_b).days) >= 3660:
        raise HTTPException(422, "Chaque période doit durer au maximum 3 660 jours")
    in_a = and_(TrackHistory.played_at >= a_start, TrackHistory.played_at < a_end)
    in_b = and_(TrackHistory.played_at >= b_start, TrackHistory.played_at < b_end)
    filters = [TrackHistory.user_id == user_id, or_(in_a, in_b)]
    day = func.date(TrackHistory.played_at)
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
            columns += [record.id.label("album_id"), record.name.label("album")]
            groups += [record.id, record.name]
        counts = (ranking.with_only_columns(*columns).group_by(*groups).having(delta != 0).subquery())
        position = func.row_number().over(
            partition_by=counts.c.delta > 0,
            order_by=(func.abs(counts.c.delta).desc(), counts.c.id),
        ).label("position")
        ranked = select(*counts.c, position).subquery()
        query = select(*ranked.c).where(ranked.c.position <= 5).order_by(ranked.c.position)
        results = {"up": [], "down": []}
        for row in db.exec(query):
            item = {"id": row.id, "name": row.name, "a": row.a, "b": row.b, "delta": row.delta}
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


MEMORY_SIZE = 3
MEMORY_CANDIDATES = 20


@router.get("/memories")
async def memories(user_id: UserId, db: Database):
    """
    Souvenirs de l'accueil : les titres les plus écoutés il y a un an (semaine de l'anniversaire), et ceux qu'on
    n'écoute plus depuis 6 mois. Un morceau réécouté depuis sous une autre version (réédition, autre ISRC) n'est
    pas « oublié ». Si toutes les écoutes viennent de Spotify, les titres que Spotify ne peut plus lire sont écartés ;
    avec une autre source (Apple Music…), on les garde : l'utilisateur peut encore les écouter ailleurs.
    """
    today = datetime.now(timezone.utc).date()
    year = today.year - 1
    anniversary = today.replace(year=year, day=min(today.day, monthrange(year, today.month)[1]))
    start = anniversary - timedelta(days=6)
    start_at, end_at = day_bounds(start, anniversary)
    cutoff = months_before(today, 6)
    count = func.count(TrackHistory.id)
    latest = func.max(TrackHistory.played_at)
    spotify = spotify_ids().subquery()
    # Artiste et pochette de l'album : l'accueil les affiche à côté des titres.
    # Marge de candidats : doublons de versions et titres illisibles sont retirés ensuite.
    base = (select(Track.id, Track.title, count, latest, Artist.name, Album.image_url, spotify.c.spotify_id)
            .select_from(TrackHistory)
            .join(Track, Track.id == TrackHistory.track_id)
            .outerjoin(Artist, Artist.id == Track.artist_id)
            .outerjoin(Album, Album.id == Track.album_id)
            .outerjoin(spotify, spotify.c.track_id == Track.id)
            .where(TrackHistory.user_id == user_id)
            .group_by(Track.id, Track.title, Artist.name, Album.image_url, spotify.c.spotify_id)
            .order_by(count.desc(), latest.desc(), Track.id).limit(MEMORY_CANDIDATES))

    anniversary_rows = db.exec(base.where(TrackHistory.played_at >= start_at, TrackHistory.played_at < end_at)).all()
    forgotten_rows = db.exec(base.having(count >= 2, latest < datetime.combine(cutoff, time.min))).all()
    unplayable = set()
    if listens_only_on_spotify(db, user_id):
        unplayable = await unplayable_spotify_ids(user_id, db, [row[6] for row in anniversary_rows + forgotten_rows])

    def tracks(rows, seen):
        picked = []
        for track_id, title, plays, last, artist, image, spotify_id in rows:
            key = song_key(title, artist)
            if key in seen or (spotify_id and spotify_id in unplayable):
                continue
            seen.add(key)
            picked.append({"id": track_id, "name": title, "plays": plays, "last_date": last.date(), "artist": artist,
                           "image": image})
            if len(picked) == MEMORY_SIZE:
                break
        return picked

    return {"start": start, "end": anniversary,
            "anniversary": tracks(anniversary_rows, set()),
            "forgotten": tracks(forgotten_rows, songs_played_since(db, user_id, datetime.combine(cutoff, time.min)))}
