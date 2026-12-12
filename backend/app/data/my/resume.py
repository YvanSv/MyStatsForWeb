from calendar import monthrange
from typing import Literal, Optional
from fastapi import APIRouter, Cookie, Depends, HTTPException, Query
from sqlalchemy import Integer, cast, func, desc
from sqlalchemy.orm import Session
from datetime import date, datetime, timedelta
from app.auth.utils.auth_utils import get_current_user_id
from app.database import get_session
from app.models import Album, Artist, Track, TrackHistory
from app.response_message import ResumeDataResponse
from app.utils.rating import get_formulas
from app.profile.profile_data import get_user_simple_profile

router = APIRouter()
RangeKind = Literal["lifetime", "day", "month", "season", "year"]

@router.get("", response_model=ResumeDataResponse)
async def get_resume_data(
    range: RangeKind = "year",
    offset: int = Query(0, ge=0),
    sort: str = "streams",
    user_id: int = Depends(get_current_user_id),
    db: Session = Depends(get_session),
    session_id: Optional[str] = Cookie(None)
):
    start_date, end_date = get_range_dates(range, offset)
    if range != "lifetime" and start_date is None:
        raise HTTPException(422, "Période hors du calendrier pris en charge.")
    f_track, f_album, f_artist = get_formulas()

    # On définit quel critère utiliser pour le desc()
    sort_mapping = {
        "streams": func.count(TrackHistory.id),
        "minutes": func.sum(TrackHistory.ms_played)
    }
    # Critère inconnu -> tri par nombre d'écoutes (sinon desc(None) provoque une erreur 500)
    default_sort = sort_mapping.get(sort, sort_mapping["streams"])
    artist_sort = f_artist if sort == "rating" else default_sort
    album_sort = f_album if sort == "rating" else default_sort
    track_sort = f_track if sort == "rating" else default_sort

    # Exécution des tops
    top_artists = get_top_entities(db, user_id, range, start_date, end_date, f_artist, artist_sort, Artist, Artist.id)
    top_albums = get_top_entities(db, user_id, range, start_date, end_date, f_album, album_sort, Album, Album.id)
    top_tracks = get_top_entities(db, user_id, range, start_date, end_date, f_track, track_sort, Track, Track.id)
    tops_by_sort = get_tops_by_sort(db, user_id, range, start_date, end_date)

    # STATS GLOBALES
    total_stats = get_global_stats(db,user_id,range,start_date,end_date)
    distincts = get_distinct_entities(db,user_id,range,start_date,end_date)

    if not total_stats: raise HTTPException(status_code=404, detail="No data found for this period")

    return {
        "user": get_user_simple_profile(f"{user_id}",db,session_id),
        "topArtists": top_artists,
        "topTracks": top_tracks,
        "topAlbums": top_albums,
        "tops_by_sort": tops_by_sort,
        "minutes": int(total_stats.total_ms / 60000) if total_stats.total_ms else 0,
        "streams": total_stats.total_streams or 0,
        "distinct_tracks": distincts.nb_tracks,
        "distinct_albums": distincts.nb_albums,
        "distinct_artists": distincts.nb_artists,
        **get_extra_stats(db, user_id, range, offset, start_date, end_date),
    }

def get_range_dates(range, offset, now=None):
    """Les dates hors du calendrier Python n'ont pas de bornes valides."""
    try:
        return _calculate_range_dates(range, offset, now)
    except (ValueError, OverflowError):
        return None, None


def _calculate_range_dates(range, offset, now):
    now = now or datetime.utcnow()
    start_date, end_date = None, None

    if range == "day":
        target_day = now - timedelta(days=offset)
        start_date = target_day.replace(hour=0, minute=0, second=0, microsecond=0)
        end_date = start_date + timedelta(days=1)
        
    elif range == "month":
        # Recul de X mois
        month_idx = (now.month - 1 - offset) % 12 + 1
        year_idx = now.year + (now.month - 1 - offset) // 12
        start_date = datetime(year_idx, month_idx, 1)
        days_in_month = monthrange(year_idx, month_idx)[1]
        end_date = start_date + timedelta(days=days_in_month)

    elif range == "season":
        # Saisons météorologiques, comme le dashboard : hiver déc-fév, printemps mars-mai, été juin-août, automne sept-nov.
        # Offset 0 = saison actuelle, 1 = la précédente, etc. (calcul en mois : pas de dérive de 90 jours)
        season_start_month = (12, 3, 6, 9)[(now.month % 12) // 3]
        season_start_year = now.year - (1 if now.month in (1, 2) else 0)
        months = season_start_year * 12 + (season_start_month - 1) - offset * 3
        start_date = datetime(months // 12, months % 12 + 1, 1)
        end_months = months + 3
        end_date = datetime(end_months // 12, end_months % 12 + 1, 1)

    elif range == "year":
        target_year = now.year - offset
        start_date = datetime(target_year, 1, 1)
        end_date = datetime(target_year + 1, 1, 1)
    
    return start_date, end_date

def get_tops_by_sort(db, user_id, range, start, end, limit=5):
    """Top `limit` de chaque entité pour chacun des trois critères (streams, minutes, rating).

    Retourne {"tracks"|"albums"|"artists": {"streams"|"minutes"|"rating": [lignes]}}.
    9 requêtes (3 entités x 3 critères) : le tri par minutes ou rating ne peut pas se déduire d'un
    top streams plus large, donc chaque critère passe par get_top_entities (filtré par user_id).

    Rating : mêmes règles que les classements du site (/data/my/tracks, albums, artists), qui
    utilisent la formule de get_formulas() sans seuil minimum d'écoutes. La formule inclut déjà
    log(nombre d'écoutes) : une seule écoute donne log(1)=0, donc un rating de 0 et ces éléments
    ne remontent pas. Égalités départagées par streams décroissants puis id (voir get_top_entities).
    """
    f_track, f_album, f_artist = get_formulas()
    sorts = {
        "streams": func.count(TrackHistory.id),
        "minutes": func.sum(TrackHistory.ms_played),
    }
    entities = {
        "tracks": (f_track, Track),
        "albums": (f_album, Album),
        "artists": (f_artist, Artist),
    }
    result = {}
    for key, (formula, model) in entities.items():
        criteria = {**sorts, "rating": formula}
        result[key] = {
            name: get_top_entities(db, user_id, range, start, end, formula, column, model, model.id, limit)
            for name, column in criteria.items()
        }
    return result


def get_top_entities(db, user_id, range, start, end, rating_f, sort_column, model, id_field, limit=5):
    # 1. On détermine la clé étrangère correcte dans TrackHistory (Integer PK)
    if model == Track:
        fk_column = TrackHistory.track_id
    elif model == Album:
        fk_column = TrackHistory.album_id
    else:
        fk_column = TrackHistory.artist_id

    img_column = model.image_url if hasattr(model, 'image_url') else Album.image_url
    name_column = model.name if hasattr(model, 'name') else Track.title

    # 2. Construction de la requête
    # On ajoute explicitement l'ID pour le frontend
    query = (
        db.query(
            id_field.label("id"), # Renvoie l'ID numérique
            name_column.label("name"), 
            img_column.label("image"),
            func.count(TrackHistory.id).label("streams"),
            # Minutes = somme exacte des ms puis division entière : tronquer chaque écoute avant d'additionner
            # perdrait jusqu'à 59 s par écoute (et ne correspondrait plus au tri par temps d'écoute)
            func.sum(TrackHistory.ms_played).op("/")(60000).label("minutes"),
            rating_f.label("rating")
        )
    )

    # 3. JOINTURES (Utilisation des IDs Integer)
    query = query.join(TrackHistory, id_field == fk_column)

    # La formule de rating utilise Track.duration_ms : pour les artistes et les albums, Track doit être
    # joint explicitement, sinon PostgreSQL fait un produit cartésien (requête très lente, compteurs faux)
    if model != Track:
        query = query.join(Track, Track.id == TrackHistory.track_id)
    
    # Si on demande le Top Tracks, il nous faut l'image de l'album
    if model == Track:
        query = query.outerjoin(Album, Album.id == Track.album_id)

    # 4. FILTRES
    query = query.filter(TrackHistory.user_id == user_id)
    if range != "lifetime" and start and end:
        query = query.filter(TrackHistory.played_at >= start, TrackHistory.played_at < end)
    
    return query.group_by(id_field, name_column, img_column).order_by(desc(sort_column), desc(func.count(TrackHistory.id)), id_field).limit(limit).all()

def get_distinct_entities(db, user_id, range, start_date, end_date):
    stats_query = db.query(
        func.count(func.distinct(TrackHistory.track_id)).label("nb_tracks"),
        func.count(func.distinct(TrackHistory.album_id)).label("nb_albums"),
        func.count(func.distinct(TrackHistory.artist_id)).label("nb_artists")
    ).filter(TrackHistory.user_id == user_id)
    
    if range != "lifetime":
        stats_query = stats_query.filter(TrackHistory.played_at >= start_date, TrackHistory.played_at < end_date)
    return stats_query.first()

def get_global_stats(db,user_id,range,start_date,end_date):
    stats_query = db.query(
        func.sum(TrackHistory.ms_played).label("total_ms"),
        func.count(TrackHistory.id).label("total_streams")
    ).filter(TrackHistory.user_id == user_id)
    
    if range != "lifetime": stats_query = stats_query.filter(TrackHistory.played_at >= start_date, TrackHistory.played_at < end_date)
    return stats_query.first()


def compute_streaks(dates, today):
    """Séries de jours consécutifs à partir de dates distinctes (objets date).

    Retourne (plus longue série, série en cours). La série en cours se termine au dernier jour
    d'écoute et ne compte que si ce jour est aujourd'hui ou hier (sinon 0).
    """
    days = sorted(set(dates))
    if not days:
        return 0, 0
    longest = run = 1
    for prev, cur in zip(days, days[1:]):
        run = run + 1 if (cur - prev).days == 1 else 1
        longest = max(longest, run)
    current = run if (today - days[-1]).days in (0, 1) else 0
    return longest, current


def _to_date(value):
    # func.date renvoie une chaîne sous SQLite et un objet date sous PostgreSQL
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    return date.fromisoformat(str(value)[:10])


def get_extra_stats(db, user_id, range, offset, start_date, end_date, today=None):
    """Champs additionnels du résumé : période précédente, séries, nouveaux artistes."""
    today = today or datetime.utcnow().date()
    lifetime = range == "lifetime" or not (start_date and end_date)
    base = TrackHistory.user_id == user_id

    # Période précédente (None pour lifetime ou sans aucune donnée)
    previous_minutes = previous_streams = None
    if not lifetime:
        prev_start, prev_end = get_range_dates(range, offset + 1)
        if prev_start and prev_end:
            prev = get_global_stats(db, user_id, range, prev_start, prev_end)
            if prev and prev.total_streams:
                previous_minutes = int((prev.total_ms or 0) / 60000)
                previous_streams = prev.total_streams

    # Séries : calculées sur des dates UTC (played_at est stocké en UTC), donc une écoute
    # tardive peut compter pour la veille ou le lendemain selon le fuseau de l'utilisateur.
    day = func.date(TrackHistory.played_at)
    q = db.query(day).filter(base)
    if not lifetime:
        q = q.filter(TrackHistory.played_at >= start_date, TrackHistory.played_at < end_date)
    longest, current = compute_streaks([_to_date(r[0]) for r in q.distinct().all()], today)

    # Artistes dont la première écoute (toutes périodes confondues) tombe dans la période
    first = (
        db.query(func.min(TrackHistory.played_at).label("first_at"))
        .filter(base, TrackHistory.artist_id.isnot(None))
        .group_by(TrackHistory.artist_id)
        .subquery()
    )
    nq = db.query(func.count()).select_from(first)
    if not lifetime:
        nq = nq.filter(first.c.first_at >= start_date, first.c.first_at < end_date)
    new_artists = nq.scalar() or 0

    return {
        "previous_minutes": previous_minutes,
        "previous_streams": previous_streams,
        "longest_streak_days": longest,
        "current_streak_days": current,
        "new_artists": new_artists,
    }
