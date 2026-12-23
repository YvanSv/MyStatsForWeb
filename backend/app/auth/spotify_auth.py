from datetime import datetime, timedelta, timezone
import os
import secrets
from typing import Optional
from urllib.parse import urlencode
from dotenv import load_dotenv
from fastapi import APIRouter, Depends, Request, Response
from fastapi.responses import RedirectResponse
import httpx
from sqlmodel import Session, select
from app.models import MusicProvider, User, UserAccount
from app.database import get_session
from app.analytics import record_event
from app.analytics.api_calls import record_http_call
from .utils.auth_utils import create_uuid_session, delete_spotify_state_cookie, set_session_cookie, set_spotify_state_cookie, SPOTIFY_STATE_COOKIE

load_dotenv()

CLIENT_ID = os.getenv("SPOTIFY_CLIENT_ID")
CLIENT_SECRET = os.getenv("SPOTIFY_CLIENT_SECRET")
REDIRECT_URI = os.getenv("SPOTIFY_REDIRECT_URI")
FRONTEND_URL = os.getenv("FRONTEND_URL")

router = APIRouter(prefix="/auth")

@router.get(
    "/spotify-login",
    summary="Initier la connexion Spotify",
    responses={
        302: {
            "description": "Redirection vers l'URL d'autorisation de Spotify",
            "headers": {
                "Location": {
                    "description": "URL de Spotify contenant client_id, scope et redirect_uri",
                    "schema": {"type": "string"}
                }
            }
        }
    }
)
def spotify_login():
    """
    Construit l'URL d'authentification Spotify et redirige l'utilisateur vers le portail de consentement.

    **Fonctionnement technique :**
    1. Définit les privilèges (Scopes) nécessaires à MyStatsfy.
    2. Encode les paramètres de sécurité et d'identification.
    3. Renvoie un code de statut **302 Found** pour forcer le navigateur à changer de domaine.

    **Permissions demandées (Scopes) :**
    - `user-read-recently-played` : Nécessaire pour synchroniser l'historique d'écoute.
    - `user-modify-playback-state` : Permet les contrôles de lecture (pause, reprise, suivant, précédent) — Spotify Premium requis.
    - `user-top-read` : Utilisé pour générer les classements des 50 meilleurs titres/artistes.
    - `playlist-modify-private` : Création des playlists privées générées depuis l'accueil (À redécouvrir, découvertes, indémodables).
    - `user-read-private` / `user-read-email` : Essentiel pour la création et la liaison du compte MyStatsfy.
    """
    # Anti-CSRF : state aléatoire envoyé à Spotify et mémorisé dans un cookie httponly, vérifié au callback
    state = secrets.token_urlsafe(32)

    # Liste des scopes pour accéder aux données de l'utilisateur
    scopes = [
        "user-read-recently-played",
        "user-read-currently-playing",
        "user-read-playback-state",
        "user-modify-playback-state",
        "user-top-read",
        "playlist-modify-private",
        "user-read-private",
        "user-read-email"
    ]
    
    params = {
        "client_id": CLIENT_ID,
        "response_type": "code",
        "scope": " ".join(scopes),
        "redirect_uri": REDIRECT_URI,
        "show_dialog": "true",
        "state": state
    }

    redirect = RedirectResponse(f"https://accounts.spotify.com/authorize?{urlencode(params)}")
    set_spotify_state_cookie(redirect, state)
    return redirect

@router.get("/callback", summary="Callback Spotify : Échange du code et liaison")
async def callback(
    request: Request,
    code: Optional[str] = None,
    state: Optional[str] = None,
    error: Optional[str] = None,
    session: Session = Depends(get_session)
):
    """
    Point d'entrée pour le retour d'authentification de Spotify.
    
    Cette fonction réalise le flux d'authentification complet :
    
    1. **Échange de jetons** : Échange le code d'autorisation contre un `access_token` (valide 1h) et un `refresh_token` (permanent).
    2. **Identification** : Appelle l'API Spotify `/me` pour obtenir l'identifiant unique et l'email de l'utilisateur.
    3. **Stratégie de réconciliation (Liaison)** :
        * **Cas A (Liaison)** : Si l'utilisateur est déjà connecté à MyStatsfy, lie le compte Spotify à son profil actuel.
        * **Cas B (Reconnexion)** : Si non connecté, cherche un utilisateur existant avec cet ID Spotify.
        * **Cas C (Email déjà utilisé)** : Si l'email Spotify correspond à un compte existant non lié à ce compte Spotify, la connexion est REFUSÉE (`/auth?error=spotify_email_already_registered`) : l'utilisateur doit se connecter par email puis lier Spotify depuis son compte. (Ancien comportement : fusion automatique, supprimée car l'email Spotify n'est pas garanti vérifié.)
        * **Cas D (Inscription)** : Si aucun compte n'existe, crée un nouvel utilisateur MyStatsfy.
    4. **Session** : Génère ou met à jour le `session_id` et l'enregistre dans un cookie sécurisé (HttpOnly).
    
    **Redirections :**
    - Vers `/account?linked=true` en cas de liaison réussie.
    - Vers `/` pour une connexion standard.
    - Vers `/account?error=...` en cas de conflit (compte Spotify déjà lié ailleurs).
    """
    def fail(path: str, err: str) -> RedirectResponse:
        r = RedirectResponse(url=f"{FRONTEND_URL}{path}?error={err}")
        delete_spotify_state_cookie(r)
        return r

    # --- GESTION DES ERREURS ---
    if error:
        return fail("/auth", error)
    # Anti-CSRF : le state de la requête doit égaler celui du cookie posé par /spotify-login
    state_cookie = request.cookies.get(SPOTIFY_STATE_COOKIE)
    if not state or not state_cookie or not secrets.compare_digest(state.encode(), state_cookie.encode()):
        return fail("/auth", "invalid_state")
    if not code: 
        return fail("/auth", "missing_code")

    async with httpx.AsyncClient() as client:
        # 1. Échange du code contre les tokens (Inchangé)
        token_res = await client.post(
            "https://accounts.spotify.com/api/token",
            data={
                "grant_type": "authorization_code",
                "code": code,
                "redirect_uri": REDIRECT_URI,
                "client_id": CLIENT_ID,
                "client_secret": CLIENT_SECRET,
            },
            headers={"Content-Type": "application/x-www-form-urlencoded"},
        )
        record_http_call("https://accounts.spotify.com/api/token", token_res.status_code)
        if token_res.status_code != 200: 
            return fail("/auth", "spotify_token_error")

        token_data = token_res.json()
        access_token = token_data["access_token"]
        refresh_token = token_data.get("refresh_token")
        # UTC naïf : la colonne expires_at est un timestamp sans fuseau
        expiration_date = datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(seconds=token_data.get("expires_in", 3600))

        # 2. Récupération du profil Spotify (Inchangé)
        user_res = await client.get(
            "https://api.spotify.com/v1/me",
            headers={"Authorization": f"Bearer {access_token}"}
        )
        record_http_call("https://api.spotify.com/v1/me", user_res.status_code)
        if user_res.status_code != 200: 
            return fail("/auth", "spotify_profile_error")

        user_info = user_res.json()
        spotify_id = user_info["id"]
        spotify_email = user_info.get("email")

    # --- NOUVELLE LOGIQUE DE RÉCONCILIATION ---
    current_session_id = request.cookies.get("session_id")
    user = None
    target_path = "/"

    # A. On cherche si ce compte Spotify est déjà lié à QUELQU'UN
    account_statement = select(UserAccount).where(
        UserAccount.provider == MusicProvider.SPOTIFY,
        UserAccount.provider_user_id == spotify_id
    )
    existing_account = session.exec(account_statement).first()

    # B. Stratégie pour trouver l'utilisateur "User"
    if current_session_id:
        # L'utilisateur est déjà connecté à son compte MyStatsfy (Email/Pass)
        user = session.exec(select(User).where(User.session_id == current_session_id)).first()
        if user: target_path = "/account?linked=true"
    already_logged_in = user is not None
    
    if not user and existing_account:
        # Reconnexion simple : On a trouvé le compte Spotify, on prend l'user associé
        user = session.exec(select(User).where(User.id == existing_account.user_id)).first()
    
    if not user and spotify_email:
        # Pas de fusion automatique par email (Spotify ne garantit pas l'email vérifié : prise de contrôle
        # possible). Ici le compte Spotify n'est lié à personne (sinon traité plus haut) : on refuse.
        if session.exec(select(User).where(User.email == spotify_email)).first():
            return fail("/auth", "spotify_email_already_registered")

    # C. Création de l'utilisateur si vraiment rien trouvé
    is_new_user = not user
    if not user:
        user = User(
            email=spotify_email or f"{spotify_id}@spotify.user",
            # Spotify peut renvoyer "display_name": null : repli sur la partie locale de l'email puis "Inconnu"
            display_name=user_info.get("display_name") or (spotify_email or "").split("@")[0] or "Inconnu",
            session_id=create_uuid_session()
        )
        session.add(user)
        session.flush() # Pour récupérer user.id

    # D. Mise à jour ou création du UserAccount (Le lien technique)
    if existing_account and existing_account.user_id != user.id:
        # Sécurité : Le compte Spotify est déjà lié à un AUTRE utilisateur
        return fail("/account", "spotify_already_linked")

    is_new_link = not existing_account
    if not existing_account:
        existing_account = UserAccount(
            provider=MusicProvider.SPOTIFY,
            provider_user_id=spotify_id,
            user_id=user.id
        )
    
    # Mise à jour des tokens dans UserAccount
    existing_account.provider_email = spotify_email
    existing_account.access_token = access_token
    if refresh_token: 
        existing_account.refresh_token = refresh_token
    existing_account.expires_at = expiration_date
    
    session.add(existing_account)

    # On s'assure que l'utilisateur a une session_id pour le cookie
    if not user.session_id:
        user.session_id = create_uuid_session()
        session.add(user)

    session.commit()

    # Mesure d'audience (après le commit : un échec ici ne bloque pas la connexion)
    if is_new_user:
        record_event(session, "signup", user.id, {"method": "spotify"})
    elif not already_logged_in:
        record_event(session, "login", user.id, {"method": "spotify"})
    if is_new_link:
        record_event(session, "spotify_link", user.id)
    
    # --- RÉPONSE ET COOKIE (Inchangé) ---
    response = RedirectResponse(url=f"{FRONTEND_URL}{target_path}")
    set_session_cookie(response, user.session_id)
    delete_spotify_state_cookie(response)
    return response