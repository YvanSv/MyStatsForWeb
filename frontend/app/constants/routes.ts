const configuredApiUrl = process.env.NEXT_PUBLIC_API_URL?.trim();
// En production, une URL absente ferait contacter localhost sans le moindre message : on échoue dès le build
if (!configuredApiUrl && process.env.NODE_ENV === "production")
  throw new Error("NEXT_PUBLIC_API_URL doit être définie en production (URL du backend, ex. https://api.exemple.fr).");
// Sans slash final, pour ne pas produire « http://hote//auth » quand la variable en contient un
/** Adresse du backend lui-même : appels côté serveur (métadonnées), envoi des fichiers Spotify et WebSocket */
export const DIRECT_API_URL = (configuredApiUrl || "http://127.0.0.1:8000").replace(/\/+$/, "");
/** Chemin du relais vers le backend sur le domaine du site (règle de redirection dans next.config.ts) */
export const API_PROXY_PATH = "/api";
// NEXT_PUBLIC_API_PROXY=on : le navigateur passe par le relais. Le cookie de session est alors posé sur le domaine du site,
// et non sur celui du backend où il serait un cookie tiers, bloqué par Safari sur iPhone (connexion impossible).
export const API_PROXY_ENABLED = process.env.NEXT_PUBLIC_API_PROXY?.trim() === "on";
const API_BASE_URL = API_PROXY_ENABLED ? API_PROXY_PATH : DIRECT_API_URL;
const API_AUTH = API_BASE_URL+"/auth";
const API_IMPORT = API_BASE_URL+"/import";
const API_MY_DATA = API_BASE_URL+"/data/my";
const API_ALL_DATA = API_BASE_URL+"/data/all";
const API_ADMIN = API_BASE_URL+"/admin";

export const API_ENDPOINTS = {
  REGISTER: `${API_AUTH}/register`,
  LOGIN: `${API_AUTH}/login`,
  LOGOUT:`${API_AUTH}/logout`,
  ME: `${API_AUTH}/me`,
  EDIT_INFOS: `${API_AUTH}/update`,
  DELETE_ACCOUNT: `${API_AUTH}/delete`,
  SPOTIFY_LOGIN: `${API_AUTH}/spotify-login`,
  IMPORT_TICKET: `${API_AUTH}/import-ticket`,

  // Gros fichiers longs à traiter : envoyés directement au backend (sans relais), avec un ticket d'import
  SPOTIFY_IMPORT: `${DIRECT_API_URL}/import/spotify`,
  SPOTIFY_ENRICHMENT: `${API_IMPORT}/spotify/enrichment`,
  APPLE_IMPORT:`${API_IMPORT}/apple`,
  IMPORT_BATCHES: `${API_IMPORT}/batches`,
 
  HOME_DATA: `${API_BASE_URL}/data/overview`,

  SPOTIFY_STATUS:`${API_BASE_URL}/spotify/status`,
  PROFILE_DATA: `${API_BASE_URL}/profile`,
  PROFILE_DATA_TOPS: `${API_BASE_URL}/profile/tops`,
  SIMPLE_PROFILE_DATA: `${API_BASE_URL}/profile/simple`,
  EDITABLE_PROFILE_DATA: `${API_BASE_URL}/edit-profile`,
  DASHBOARD_DATA: `${API_BASE_URL}/profile/dashboard`,
  // Direct aussi (un relais ne transmet pas forcément les WebSockets), avec le ticket d'import
  WEBSOCKET_PROGRESS: `${DIRECT_API_URL}/ws/progress`,
  
  ALL_TRACKS:`${API_ALL_DATA}/tracks`,
  ALL_TRACKS_METADATA:`${API_ALL_DATA}/tracks/metadata`,
  ALL_ARTISTS:`${API_ALL_DATA}/artists`,
  ALL_ARTISTS_METADATA:`${API_ALL_DATA}/artists/metadata`,
  ALL_ALBUMS:`${API_ALL_DATA}/albums`,
  ALL_ALBUMS_METADATA:`${API_ALL_DATA}/albums/metadata`,

  TRACKS:`${API_MY_DATA}/tracks`,
  TRACKS_METADATA:`${API_MY_DATA}/tracks/metadata`,
  ARTISTS:`${API_MY_DATA}/artists`,
  ARTISTS_METADATA:`${API_MY_DATA}/artists/metadata`,
  ALBUMS:`${API_MY_DATA}/albums`,
  ALBUMS_METADATA:`${API_MY_DATA}/albums/metadata`,
  CLEAR_ACCOUNT: `${API_MY_DATA}/clear`,
  REFRESH_USER_DATA: `${API_MY_DATA}/refresh`,
  TODAY_STATS: `${API_MY_DATA}/today`,
  WEEKLY_STATS: `${API_MY_DATA}/weekly`,
  JOURNAL: `${API_MY_DATA}/journal`,
  LIBRARY_SEARCH: `${API_MY_DATA}/search`,
  COMPARISON: `${API_MY_DATA}/compare`,
  COMPARISON_INSIGHTS: `${API_MY_DATA}/compare/insights`,
  // Gabarit : {kind} vaut rediscover | discoveries | timeless | year_ago | gems
  PLAYLIST_PREVIEW: `${API_MY_DATA}/playlists/{kind}`,
  PLAYLISTS: `${API_MY_DATA}/playlists`,
  CURRENTLY_PLAYING: `${API_MY_DATA}/currently-playing`,
  PAUSE: `${API_MY_DATA}/currently-playing/pause`,
  RESUME: `${API_MY_DATA}/currently-playing/resume`,
  NEXT: `${API_MY_DATA}/currently-playing/next`,
  PREVIOUS: `${API_MY_DATA}/currently-playing/previous`,
  SHARE: `${API_MY_DATA}/resume`,
  // Gabarit : {entity} vaut tracks | albums | artists (voir hooks/useApiMyDatas.getItemDetail)
  ITEM_DETAIL: `${API_MY_DATA}/{entity}/{id}/detail`,

  ERRORS: `${API_ADMIN}/errors`,
  ERRORS_NORMALIZE: `${API_ADMIN}/errors/normalize`,
  MERGE_REQUESTS: `${API_ADMIN}/merge-requests`,
  CREATE_REQUESTS: `${API_ADMIN}/create-requests`,
  KPI: `${API_ADMIN}/kpi`,
  KPI_API_CALLS: `${API_ADMIN}/kpi/api-calls`,
  KPI_API_QUEUE: `${API_ADMIN}/kpi/api-queue`,
  EVENTS: `${API_BASE_URL}/events`,
};

export const FRONT_ROUTES = {
  ACCUEIL: '/',
  AUTH: '/auth',
  MY_RANKINGS: '/my',
  MY_TRACKS: '/my/tracks',
  MY_ALBUMS: '/my/albums',
  MY_ARTISTS: '/my/artists',
  MY_JOURNAL: '/my/journal',
  MY_COMPARE: '/my/compare',
  IMPORT: '/import',
  ACCOUNT: '/account',
  DASHBOARD: '/profile/dashboard',
  ABOUT: '/about',
  PROFILE: '/profile',
  PROFILE_EDIT: '/profile/edit',
  HELP: '/faq',
  SETTINGS: '/settings',
  GLOBAL_TRACKS: '/all/tracks',
  GLOBAL_ALBUMS: '/all/albums',
  GLOBAL_ARTISTS: '/all/artists',
  RESUME: '/resume',
  ADMIN: '/admin',
  ADMIN_CREATE_REQUESTS: '/admin/create-requests',
  ADMIN_MERGE_REQUESTS: '/admin/merge-requests',
  ADMIN_CONFLICTS: '/admin/conflits',
  ADMIN_DASHBOARD: '/admin/dashboard',
}
