from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi_cache import FastAPICache
from contextlib import asynccontextmanager
import asyncio
from sqlmodel import Session
from .database import create_db_and_tables, engine
from .analytics import api_calls
from .auth import router as auth_router
from .data import router as overview_router
from .data.my import router as my_data_router
from .data.everyone import router as all_data_router
from .data_import.workers.spotify import router as status_router
from .data_import.workers.spotify.utils.spotify_token import SpotifyReconnectRequiredError, SpotifyTokenUnavailableError
from .profile import router as profile_router
from .utils.progress_manager import router as utils_router
from .utils.cors import ALLOWED_ORIGINS
from .utils.cache_backend import BoundedMemoryCache
from .data_import import router as import_router
from .admin import router as admin_router
from .analytics import router as analytics_router

@asynccontextmanager
async def lifespan(app: FastAPI):
    create_db_and_tables()
    FastAPICache.init(BoundedMemoryCache())
    # Compteurs d'appels aux API externes : écrits en base chaque minute, et une dernière fois à l'arrêt
    flusher = asyncio.create_task(api_calls.flush_loop(lambda: Session(engine)))
    yield
    flusher.cancel()
    with Session(engine) as db:
        api_calls.flush(db)

app = FastAPI(title="MyStats Spotify API",lifespan=lifespan)

@app.middleware("http")
async def remember_session(request: Request, call_next):
    """Les appels aux API externes faits pendant cette requête sont attribués à son utilisateur."""
    token = api_calls.current_session.set(request.cookies.get("session_id"))
    try:
        return await call_next(request)
    finally:
        api_calls.current_session.reset(token)


@app.exception_handler(SpotifyReconnectRequiredError)
async def spotify_reconnect(_request: Request, _exc: SpotifyReconnectRequiredError):
    return JSONResponse(status_code=409, content={"detail": "Reconnecte ton compte Spotify pour continuer."})


@app.exception_handler(SpotifyTokenUnavailableError)
async def spotify_token_unavailable(_request: Request, _exc: SpotifyTokenUnavailableError):
    return JSONResponse(status_code=502, content={"detail": "L’authentification Spotify est temporairement indisponible."})


app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router)
app.include_router(import_router)
app.include_router(utils_router)
app.include_router(status_router)
app.include_router(my_data_router)
app.include_router(all_data_router)
app.include_router(profile_router)
app.include_router(overview_router)
app.include_router(admin_router)
app.include_router(analytics_router)

@app.get("/")
def read_root(): return {"status": "online", "message": "API MyStatsWeb opérationnelle"}
