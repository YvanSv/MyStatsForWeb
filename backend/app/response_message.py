from pydantic import BaseModel
from typing import Optional, Dict, List
from datetime import datetime

# --- 1. CLASSES DE BASE (Abstractions) ---

class BaseResponse(BaseModel):
    status: str = "success"

class MessageResponse(BaseResponse):
    message: str

class BaseMetadataResponse(BaseModel):
    max_streams: int
    max_minutes: int
    max_rating: float
    date_min: Optional[str]
    date_max: Optional[str]

class BaseStatsResponse(BaseModel):
    play_count: int
    total_minutes: float
    engagement: float
    rating: float

# --- 3. STATISTIQUES MUSICALES (Héritage) ---

# Métadonnées pour les filtres
class AlbumMetadataResponse(BaseMetadataResponse): pass
class ArtistMetadataResponse(BaseMetadataResponse): pass
class TrackMetadataResponse(BaseMetadataResponse): pass

# Objets de statistiques
class AlbumStatsResponse(BaseStatsResponse):
    id: int
    name: str
    artist: str
    cover: Optional[str]

class ArtistStatsResponse(BaseStatsResponse):
    id: int
    name: str
    image_url: Optional[str]
    total_minutes: int  # Override pour les artistes

class TrackStatsResponse(BaseStatsResponse):
    id: int
    title: str
    artist: str
    album: str
    cover: Optional[str]
    duration_ms: int | None
    total_minutes: int

# --- 4. PROFIL & SOCIAL ---

class ProfileItem(BaseModel):
    # Identifiants internes, pour les liens vers les pages de détail
    id: Optional[int] = None
    album_id: Optional[int] = None
    artist_id: Optional[int] = None
    name: str
    album_name: Optional[str] = None
    artist_name: Optional[str] = None
    image_url: Optional[str] = None
    count: int
    minutes: int
    engagement: float
    rating: float

class RecentTrack(BaseModel):
    id: int
    title: str
    artist: str
    image_url: Optional[str] = None
    played_at: datetime

class BaseUserProfile(BaseModel):
    display_name: str
    bio: str
    avatar: str
    banner: str
    perms: Dict[str, bool]

class UserSettingsResponse(BaseModel):
    display_name: str
    bio: Optional[str]
    slug: Optional[str] = None
    avatar_url: Optional[str]
    banner_url: Optional[str]
    perms: Dict[str, bool]
    # Avatar affiché ailleurs quand avatar_url est vide : l'édition montre le même
    default_avatar_url: Optional[str] = None

class SpotifyTopItem(BaseModel):
    name: str
    img_url: Optional[str]
    rating: int
    isTrack: bool
    artist_name: Optional[str] = None
    album_name: Optional[str] = None
    # Ids internes, pour les pages de détail (None si l'élément Spotify n'est pas dans la base)
    id: Optional[int] = None
    album_id: Optional[int] = None
    artist_id: Optional[int] = None

class UserProfileTopsResponse(BaseModel):
    top_track: Optional[SpotifyTopItem] = None
    top_artist: Optional[SpotifyTopItem] = None

class UserProfileResponse(BaseUserProfile):
    total_minutes: int
    total_streams: int
    peak_hour: str
    top_50_tracks: List[ProfileItem]
    top_50_artists: List[ProfileItem]
    top_50_albums: List[ProfileItem]
    recent_tracks: List[RecentTrack]


class UserUpdateResponse(BaseResponse):
    message: str = "Profil mis à jour avec succès"
    user: UserSettingsResponse

class ItemBrief(BaseModel):
    id: Optional[int] = None
    name: str
    minutes: int
    rating: float
    streams: int
    image: Optional[str]

class TopsBySort(BaseModel):
    streams: List[ItemBrief] = []
    minutes: List[ItemBrief] = []
    rating: List[ItemBrief] = []

class TopsBySortByEntity(BaseModel):
    tracks: TopsBySort
    albums: TopsBySort
    artists: TopsBySort

class DailyActivity(BaseModel):
    date: str
    streams: int
    minutes: int

class PlayMemory(BaseModel):
    """Souvenir d'écoute : premier titre de la période, ou titre le plus écouté d'affilée (count)."""
    name: str
    artist: Optional[str] = None
    image: Optional[str] = None
    played_at: Optional[datetime] = None
    count: Optional[int] = None

class ResumeDataResponse(BaseModel):
    user: BaseUserProfile
    topArtists: List[ItemBrief]
    topTracks: List[ItemBrief]
    topAlbums: List[ItemBrief]
    tops_by_sort: Optional[TopsBySortByEntity] = None
    minutes: int
    streams: int
    distinct_tracks: int
    distinct_albums: int
    distinct_artists: int
    previous_minutes: Optional[int] = None
    previous_streams: Optional[int] = None
    longest_streak_days: Optional[int] = None
    current_streak_days: Optional[int] = None
    new_artists: Optional[int] = None
    # Widgets graphiques, visuels et souvenirs (heures et dates en UTC)
    hourly: List[int] = []
    weekdays: List[int] = []
    daily: List[DailyActivity] = []
    engagement: Optional[float] = None
    gallery_albums: List[ItemBrief] = []
    gallery_artists: List[ItemBrief] = []
    first_play: Optional[PlayMemory] = None
    longest_repeat: Optional[PlayMemory] = None
    year_ago_top: Optional[ItemBrief] = None

# --- 5. SYSTÈME & MAINTENANCE ---

class GlobalStatsResponse(BaseModel):
    users: int
    streams: int
    tracks: int
    albums: int
    artists: int

class MaintenanceTaskResponse(BaseResponse):
    message: str

class SpotifyStatusResponse(BaseModel):
    is_rate_limited: bool
    retry_after_seconds: int
    message: Optional[str] = "System Operational"

class UploadSuccessResponse(BaseResponse):
    added: Optional[int] = 0
    info: Optional[str] = None
    duplicates: int = 0
    skipped: int = 0
