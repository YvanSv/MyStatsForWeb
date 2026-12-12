import os

import spotipy
from spotipy.oauth2 import SpotifyClientCredentials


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
        client_secret=client_secret
    )
    return spotipy.Spotify(auth_manager=auth_manager)

def get_spotify_users_client(access_token):
    """
    Initialise et retourne un client Spotify (mode Client-to-Server)
    """
    return spotipy.Spotify(auth=access_token)