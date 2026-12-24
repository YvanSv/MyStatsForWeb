from fastapi import APIRouter
from .tracks import router as tracks_router
from .artists import router as artists_router
from .albums import router as albums_router
from .clear import router as clear_router
from .today import router as today_router
from .weekly import router as weekly_router
from .explore import router as explore_router
from .compare_insights import router as compare_insights_router
from .covers import router as covers_router
from .refresh import router as refresh_router
from .currently_playing import router as currently_playing_router
from .resume import router as resume_router
from .item_detail import router as item_detail_router
from .smart_playlists import router as smart_playlists_router

router = APIRouter(prefix="/data/my", tags=["My datas"])
router.include_router(albums_router, prefix="/albums")
router.include_router(artists_router, prefix="/artists")
router.include_router(tracks_router, prefix="/tracks")
router.include_router(clear_router, prefix="/clear")
router.include_router(today_router, prefix="/today")
router.include_router(weekly_router, prefix="/weekly")
router.include_router(explore_router)
router.include_router(compare_insights_router)
router.include_router(covers_router)
router.include_router(refresh_router, prefix="/refresh")
router.include_router(currently_playing_router, prefix="/currently-playing")
router.include_router(resume_router, prefix="/resume")
router.include_router(smart_playlists_router)
# Chemin /{entity}/{id}/detail (entity limité à tracks|albums|artists) : aucun conflit avec /tracks, /albums, /artists ni /metadata
router.include_router(item_detail_router)
