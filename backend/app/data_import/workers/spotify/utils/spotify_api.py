import os

import spotipy
from spotipy.oauth2 import SpotifyClientCredentials

from app.analytics.api_calls import counted_requests_session


class SpotifyConfigurationError(RuntimeError):
    pass


def get_spotify_client():
    """
    Initialise et retourne un client Spotify (mode Server-to-Server)
    """
    client_id = os.getenv("SPOTIFY_CLIENT_ID", "").strip()
    client_secret = os.getenv("SPOTIFY_CLIENT_SECRET", "").strip()
    if client_id in ("", "YOUR_CLIENT_ID") or client_secret in ("", "YOUR_CLIENT_SECRET"):
        raise SpotifyConfigurationError(
            "Renseignez SPOTIFY_CLIENT_ID et SPOTIFY_CLIENT_SECRET sur le backend."
        )
    auth_manager = SpotifyClientCredentials(
        client_id=client_id,
        client_secret=client_secret,
        requests_session=counted_requests_session(),
    )
    # Chaque requête HTTP (jetons et nouvelles tentatives compris) est comptée pour le dashboard admin
    return spotipy.Spotify(auth_manager=auth_manager, requests_session=counted_requests_session())

def get_spotify_users_client(access_token):
    """
    Initialise et retourne un client Spotify (mode Client-to-Server)
    """
    return spotipy.Spotify(auth=access_token, requests_session=counted_requests_session())