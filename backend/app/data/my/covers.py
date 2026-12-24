"""Images du top de l'utilisateur (page /my) : pochettes de ses titres et albums, photos de ses artistes, les plus écoutés d'abord."""
from fastapi import APIRouter
from sqlalchemy import func
from sqlalchemy.orm import aliased
from sqlmodel import select

from app.models import Album, Artist, Track, TrackHistory

from .explore import Database, UserId

router = APIRouter()

COVERS = 12


@router.get("/covers")
def top_covers(user_id: UserId, db: Database):
    plays = func.count(TrackHistory.id)
    cover = aliased(Album)
    base = (select().select_from(TrackHistory).join(Track, Track.id == TrackHistory.track_id)
            .where(TrackHistory.user_id == user_id))
    # Titres : une pochette par album, classée par le titre le plus écouté qui la porte (12 images toujours différentes)
    per_track = (base.join(cover, cover.id == Track.album_id).with_only_columns(cover.image_url.label("image"), plays.label("plays"))
                 .where(cover.image_url.is_not(None)).group_by(Track.id, cover.image_url).subquery())
    queries = {
        "tracks": select(per_track.c.image).group_by(per_track.c.image)
        .order_by(func.max(per_track.c.plays).desc(), per_track.c.image),
        "albums": base.join(Album, Album.id == func.coalesce(TrackHistory.album_id, Track.album_id))
        .with_only_columns(Album.image_url).where(Album.image_url.is_not(None))
        .group_by(Album.image_url).order_by(plays.desc(), Album.image_url),
        "artists": base.join(Artist, Artist.id == func.coalesce(TrackHistory.artist_id, Track.artist_id))
        .with_only_columns(Artist.image_url).where(Artist.image_url.is_not(None))
        .group_by(Artist.image_url).order_by(plays.desc(), Artist.image_url),
    }
    # Regroupement par image : deux albums ou artistes partageant la même image n'apparaissent qu'une fois
    # Une seule colonne : selon la forme de la requête, SQLModel rend la valeur ou une ligne d'un élément
    out = {kind: [row if isinstance(row, str) else row[0] for row in db.exec(query.limit(COVERS)).all()]
           for kind, query in queries.items()}
    return out
